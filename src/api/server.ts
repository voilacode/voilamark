/**
 * VoilaMark API process. Background work runs in the separate worker process (src/api/worker.ts).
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
import { createApp } from './app.js';
import { assertStartupConfig, env } from './lib/env.js';
import { log } from './lib/core.js';

assertStartupConfig();
const logger = log('server');
const app = await createApp();
const server = app.listen(env.port, () => logger.info(`VoilaMark API listening on :${env.port}`));

const shutdown = () => { server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 8000).unref(); };
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
