/**
 * Job runner and scheduler loop.
 * Each tick: the scheduler enqueues due work (with dedupe keys, so two workers cannot double-enqueue),
 * then the runner claims and executes jobs. Handler side effects carry their own idempotency guards.
 */
import os from 'node:os';
import type { Job } from '@prisma/client';
import { claim, complete, fail, heartbeat } from '../lib/queue.js';
import { log } from '../lib/core.js';
import { handlers } from './handlers.js';
import { scheduleTick } from './scheduler.js';

const logger = log('worker');

export async function runJob(job: Job, workerId: string) {
  const handler = handlers[job.type];
  if (!handler) {
    await fail(job, new Error(`No handler for job type ${job.type}`));
    return 'DEAD';
  }
  const beat = setInterval(() => { heartbeat(job.id, workerId).catch(() => {}); }, 30_000);
  try {
    await handler(job);
    await complete(job);
    return 'SUCCEEDED';
  } catch (e: any) {
    const outcome = await fail(job, e);
    logger.warn('Job failed', { id: job.id, type: job.type, outcome, error: String(e?.message || e) });
    return outcome;
  } finally {
    clearInterval(beat);
  }
}

/** Process everything currently due (used by tests and by the loop). */
export async function drain(workerId = `test-${process.pid}`, max = 50) {
  let n = 0;
  while (n < max) {
    const jobs = await claim(workerId, 4);
    if (!jobs.length) break;
    for (const j of jobs) { await runJob(j, workerId); n++; }
  }
  return n;
}

export function runWorker() {
  const workerId = `${os.hostname()}:${process.pid}`;
  let stopped = false;
  let lastSchedule = 0;
  const loop = async () => {
    while (!stopped) {
      try {
        if (Date.now() - lastSchedule > 15_000) { await scheduleTick(); lastSchedule = Date.now(); }
        const jobs = await claim(workerId, 4);
        if (!jobs.length) { await new Promise((r) => setTimeout(r, 2000)); continue; }
        await Promise.all(jobs.map((j) => runJob(j, workerId)));
      } catch (e: any) {
        logger.error('Worker loop error', { error: String(e?.message || e) });
        await new Promise((r) => setTimeout(r, 5000));
      }
    }
  };
  logger.info(`Worker ${workerId} started`);
  const running = loop();
  return async () => { stopped = true; await Promise.race([running, new Promise((r) => setTimeout(r, 10_000))]); };
}
