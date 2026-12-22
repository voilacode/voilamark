/**
 * FBCA auto-discovery: every features/{name}/{name}.route.(ts|js) is mounted at /api/{name}.
 * A feature that fails to load stops startup (a silently missing route is worse than a crash).
 */
import express from 'express';
import { fileURLToPath, pathToFileURL } from 'url';
import { dirname, join } from 'path';
import { readdir } from 'fs/promises';
import { existsSync } from 'fs';
import { loggerClass } from '@voilajsx/appkit/logger';

const __dirname = dirname(fileURLToPath(import.meta.url));

export async function createApiRouter() {
  const router = express.Router();
  const logger = loggerClass.get('api-router');
  const featuresPath = join(__dirname, '../features');
  const features = await readdir(featuresPath, { withFileTypes: true });
  for (const f of features) {
    if (!f.isDirectory()) continue;
    const file = [join(featuresPath, f.name, `${f.name}.route.ts`), join(featuresPath, f.name, `${f.name}.route.js`)].find(existsSync);
    if (!file) continue;
    const { default: featureRouter } = await import(pathToFileURL(file).href);
    router.use(`/${f.name}`, featureRouter);
    logger.info(`/api/${f.name}`);
  }
  return router;
}
