/**
 * Durable job queue on PostgreSQL. Nothing lives only in memory, so restarts lose no work.
 *  - claim uses FOR UPDATE SKIP LOCKED: concurrent workers never take the same job
 *  - a running job holds a lease; when a worker dies the lease lapses and the job is claimable again
 *    (handlers are idempotent: external side effects are guarded by their own idempotency keys)
 *  - retries use exponential backoff; after maxAttempts the job is DEAD (dead letter) and visible in Admin
 *  - dedupeKey is unique: enqueueing the same logical job twice yields one job
 *  - QUEUED jobs can be cancelled; RUNNING jobs are never force-killed (unsafe mid-publish)
 */
import type { Job, Prisma } from '@prisma/client';
import { db } from './core.js';

export async function enqueue(j: { type: string; customerId?: string | null; payload?: any; runAt?: Date; dedupeKey?: string; maxAttempts?: number }) {
  const d = await db();
  const data: Prisma.JobCreateManyInput = {
    type: j.type,
    customerId: j.customerId ?? null,
    payload: j.payload ?? {},
    runAt: j.runAt ?? new Date(),
    dedupeKey: j.dedupeKey,
    maxAttempts: j.maxAttempts ?? 5,
  };
  if (!j.dedupeKey) return d.job.create({ data });
  await d.job.createMany({ data: [data], skipDuplicates: true });
  return d.job.findUnique({ where: { dedupeKey: j.dedupeKey } });
}

export async function claim(workerId: string, limit = 4, leaseMs = 120_000): Promise<Job[]> {
  const d = await db();
  return d.$queryRaw<Job[]>`
    UPDATE jobs SET status = 'RUNNING', "startedAt" = now(), "lockedBy" = ${workerId},
      "lockedUntil" = now() + (${leaseMs}::int * interval '1 millisecond'), attempts = attempts + 1
    WHERE id IN (
      SELECT id FROM jobs
      WHERE (status = 'QUEUED' AND "runAt" <= now())
         OR (status = 'RUNNING' AND "lockedUntil" < now())
      ORDER BY "runAt" LIMIT ${limit} FOR UPDATE SKIP LOCKED)
    RETURNING *`;
}

export async function heartbeat(id: string, workerId: string, leaseMs = 120_000) {
  const d = await db();
  const n = await d.$executeRaw`UPDATE jobs SET "lockedUntil" = now() + (${leaseMs}::int * interval '1 millisecond') WHERE id = ${id} AND "lockedBy" = ${workerId} AND status = 'RUNNING'`;
  return n === 1;
}

export async function complete(job: Job) {
  const d = await db();
  return (await d.job.updateMany({ where: { id: job.id, lockedBy: job.lockedBy, status: 'RUNNING' }, data: { status: 'SUCCEEDED', finishedAt: new Date(), lockedBy: null, lockedUntil: null, lastError: null } })).count === 1;
}

export const backoffMs = (attempts: number) => Math.min(10_000 * 2 ** (attempts - 1), 30 * 60_000);

export class PermanentError extends Error {}

export async function fail(job: Job, err: unknown): Promise<'DEAD' | 'QUEUED' | 'LOST'> {
  const d = await db();
  const msg = String((err as any)?.message || err).slice(0, 800);
  const dead = err instanceof PermanentError || job.attempts >= job.maxAttempts;
  const data = dead
    ? { status: 'DEAD', finishedAt: new Date(), lockedBy: null, lockedUntil: null, lastError: msg }
    : { status: 'QUEUED', runAt: new Date(Date.now() + backoffMs(job.attempts)), lockedBy: null, lockedUntil: null, lastError: msg };
  const r = await d.job.updateMany({ where: { id: job.id, lockedBy: job.lockedBy, status: 'RUNNING' }, data });
  return r.count === 1 ? (dead ? 'DEAD' : 'QUEUED') : 'LOST';
}

export async function cancelJob(id: string) {
  const d = await db();
  return (await d.job.updateMany({ where: { id, status: 'QUEUED' }, data: { status: 'CANCELLED', finishedAt: new Date() } })).count === 1;
}

export async function retryJob(id: string) {
  const d = await db();
  return (await d.job.updateMany({ where: { id, status: 'DEAD' }, data: { status: 'QUEUED', attempts: 0, runAt: new Date(), lastError: null, finishedAt: null } })).count === 1;
}
