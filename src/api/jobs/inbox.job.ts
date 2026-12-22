import type { Job } from '@prisma/client';
import { syncMailbox, classifyMessage } from '../lib/inbox.js';
import { db } from '../lib/core.js';
import { enqueue } from '../lib/queue.js';

export async function inboxSync(job: Job) { await syncMailbox(job.customerId!); }
export async function inboxClassify(job: Job) { await classifyMessage((job.payload as any).messageId); }

/** Scheduler step: sync each connected reply mailbox every two minutes. */
export async function queueInboxSyncs() {
  const d = await db();
  const conns = await d.connection.findMany({ where: { kind: 'IMAP', status: 'CONNECTED' }, select: { customerId: true } });
  const slot = Math.floor(Date.now() / 120_000);
  for (const c of conns) await enqueue({ type: 'inbox.sync', customerId: c.customerId, payload: {}, dedupeKey: `imap:${c.customerId}:${slot}`, maxAttempts: 1 });
}
