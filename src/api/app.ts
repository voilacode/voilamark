/**
 * Express application factory (used by the server and by the automated tests).
 */
import express from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { createApiRouter } from './lib/api-router.js';
import { csrfGuard } from './lib/auth.js';
import { error, security } from './lib/core.js';
import { env } from './lib/env.js';
import { BudgetError } from './lib/usage.js';
import { log } from './lib/core.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** Endpoints that legitimately receive cross-site POSTs: public forms and RFC 8058 one-click unsubscribe. */
const CSRF_EXEMPT = (req: express.Request) => req.path.startsWith('/public/');

export async function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', env.isProd ? 1 : false);

  app.use(helmet({
    contentSecurityPolicy: env.isProd ? {
      directives: {
        defaultSrc: ["'self'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
        mediaSrc: ["'self'", 'blob:'],
        styleSrc: ["'self'", "'unsafe-inline'"],
        fontSrc: ["'self'", 'data:'],
        connectSrc: ["'self'"],
        frameAncestors: ["'none'"],
      },
    } : false,
    crossOriginEmbedderPolicy: false,
  }));
  app.use(cookieParser());
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: false, limit: '200kb' }));

  app.get('/health', (_req, res) => res.json({ status: 'ok', time: new Date().toISOString() }));

  if (!env.isTest) {
    app.use('/api', security.requests(env.apiRateLimit, 15 * 60_000, { keyGenerator: (req: any) => `api:${req.ip}` }));
  }
  app.use('/api', csrfGuard(CSRF_EXEMPT));
  app.use('/api', await createApiRouter());
  app.use('/api', (_req, _res, next) => next(error.notFound('Unknown API route')));

  // Production: serve only the built web app (dist/web). Server code and source maps are never exposed.
  const webDir = path.resolve(__dirname, '../web');
  const webIndex = path.join(webDir, 'index.html');
  if (env.isProd && fs.existsSync(webIndex)) {
    app.use(express.static(webDir, { index: false, maxAge: '1h', setHeaders: (res, p) => { if (p.endsWith('.map')) res.status(404); } }));
    app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(webIndex));
  }

  // Normalise errors before appkit's handler: known business errors become clear 4xx responses,
  // and unexpected 5xx details are logged but never sent to the browser.
  const logger = log('http');
  app.use((err: any, req: express.Request, _res: express.Response, next: express.NextFunction) => {
    if (err instanceof BudgetError) return next(Object.assign(error.conflict(err.message), { type: 'LIMIT_REACHED' }));
    if (err?.name === 'MulterError') return next(error.badRequest(err.code === 'LIMIT_FILE_SIZE' ? 'File is too large' : 'Upload rejected'));
    if (err?.type === 'entity.too.large') return next(error.badRequest('Request is too large'));
    if (err?.type === 'entity.parse.failed') return next(error.badRequest('Invalid JSON'));
    if (!err?.statusCode || err.statusCode >= 500) {
      logger.error('Unhandled error', { path: req.path, message: String(err?.message || err), stack: env.isProd ? undefined : err?.stack });
      return next(error.serverError('Something went wrong. Please try again.'));
    }
    next(err);
  });
  app.use(error.handleErrors({ showStack: false, logErrors: false }));
  return app;
}
