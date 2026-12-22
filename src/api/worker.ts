/**
 * VoilaMark worker process: runs queued jobs and the scheduler, independent of any browser.
 * Start with `npm run dev:worker` (development) or `npm run start:worker` (production).
 */
import 'dotenv/config';
import { assertStartupConfig } from './lib/env.js';
import { runWorker } from './jobs/runner.js';

assertStartupConfig();
const stop = runWorker();
const shutdown = async () => { await stop(); process.exit(0); };
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
