/**
 * Scheduler: turns due database state into queued jobs. Safe with several workers because every
 * enqueue uses a dedupe key. Runs every ~15 seconds in the worker.
 */
import { db } from '../lib/core.js';
import { enqueue } from '../lib/queue.js';
import { publishJobKey } from '../features/content/content.route.js';
import { log } from '../lib/core.js';
import { queueDueEmails } from './campaign.job.js';
import { queueInboxSyncs } from './inbox.job.js';

const logger = log('scheduler');
const extra: Array<() => Promise<void>> = [];
/** Later modules register their own periodic checks here. */
export function registerSchedule(fn: () => Promise<void>) { extra.push(fn); }

export async function scheduleTick() {
  const d = await db();
  // Posts due within the next minute → publish job (runAt = scheduled time)
  const due = await d.contentItem.findMany({ where: { status: 'SCHEDULED', scheduledAt: { lte: new Date(Date.now() + 60_000) } }, select: { id: true, customerId: true, scheduledAt: true }, take: 200 });
  for (const c of due) await enqueue({ type: 'content.publish', customerId: c.customerId, payload: { contentId: c.id }, runAt: c.scheduledAt!, dedupeKey: publishJobKey(c.id, c.scheduledAt!), maxAttempts: 4 });

  // Engagement metrics, every six hours
  const slot = Math.floor(Date.now() / (6 * 3600_000));
  await enqueue({ type: 'content.metrics', payload: {}, dedupeKey: `metrics:${slot}`, maxAttempts: 1 });

  for (const fn of extra) {
    try { await fn(); } catch (e: any) { logger.warn('schedule step failed', { error: String(e?.message || e) }); }
  }
}

/** Approved discovery schedules → a search per due run, within the customer's monthly search limit. */
registerSchedule(async () => {
  const d = await db();
  const due = await d.discoverySchedule.findMany({ where: { enabled: true, approvedAt: { not: null }, nextRunAt: { lte: new Date() } }, take: 20 });
  for (const sc of due) {
    const next = new Date(Date.now() + (sc.cadence === 'DAILY' ? 1 : 7) * 86400_000);
    const claimed = await d.discoverySchedule.updateMany({ where: { id: sc.id, nextRunAt: sc.nextRunAt }, data: { nextRunAt: next, lastRunAt: new Date() } });
    if (!claimed.count) continue;
    const s = await d.discoverySearch.create({ data: { customerId: sc.customerId, mode: sc.mode, brief: sc.brief, filters: { ...(sc.filters as any), maxQueries: sc.queriesPerRun }, provider: 'serper', scheduleId: sc.id, createdById: sc.createdById } });
    await enqueue({ type: 'discovery.run', customerId: sc.customerId, payload: { searchId: s.id }, dedupeKey: `discovery:${s.id}`, maxAttempts: 3 });
  }
});

registerSchedule(queueDueEmails);
registerSchedule(queueInboxSyncs);
registerSchedule(async () => { await enqueue({ type: 'retention.purge', payload: {}, dedupeKey: `retention:${new Date().toISOString().slice(0, 10)}`, maxAttempts: 2 }); });

/** Stale reservations: an operation whose worker died never settles; release it after an hour so budgets are not held forever. */
registerSchedule(async () => {
  const d = await db();
  const stale = await d.usageLedger.findMany({ where: { status: 'RESERVED', createdAt: { lt: new Date(Date.now() - 3600_000) } }, take: 100 });
  const { release } = await import('../lib/usage.js');
  for (const r of stale) await release(r.id);
});
