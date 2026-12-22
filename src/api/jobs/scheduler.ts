/**
 * Scheduler: turns due database state into queued jobs. Safe with several workers because every
 * enqueue uses a dedupe key. Runs every ~15 seconds in the worker.
 */
import { db } from '../lib/core.js';
import { enqueue } from '../lib/queue.js';
import { publishJobKey } from '../features/content/content.route.js';
import { log } from '../lib/core.js';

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
