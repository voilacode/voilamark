/**
 * VoilaMark API process. Background work runs in the separate worker process (src/api/worker.ts).
 */
import 'dotenv/config';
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
