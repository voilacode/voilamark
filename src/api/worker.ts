/**
 * VoilaMark worker process: runs queued jobs and the scheduler, independent of any browser.
 * Start with `npm run dev:worker` (development) or `npm run start:worker` (production).
 */
import 'dotenv/config';

// AppKit's database module watches .env in development and its reload handler calls `require`,
// which does not exist in ES modules. Editing .env would otherwise crash the process.
process.on('uncaughtException', (e) => {
  if (e instanceof ReferenceError && /require is not defined/.test(e.message) && /FSWatcher|database/.test(String(e.stack))) {
    console.warn('[voilamark] Ignored AppKit .env watcher error. Restart the server to pick up .env changes.');
    return;
  }
  console.error(e);
  process.exit(1);
});
import { assertStartupConfig } from './lib/env.js';
import { runWorker } from './jobs/runner.js';

assertStartupConfig();
const stop = runWorker();
const shutdown = async () => { await stop(); process.exit(0); };
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
