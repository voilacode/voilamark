/**
 * Administration (Super Admin): provider approval and budgets, pricing and credits, integration
 * status, usage by customer, audit log, background jobs, and data retention.
 */
import express from 'express';
import { spawnSync } from 'node:child_process';
import { z } from 'zod';
import { db, parse, route, audit, monthWindow } from '../../lib/core.js';
import { requireAuth, adminOnly } from '../../lib/auth.js';
import { getSetting, setSetting, DEFAULT_SETTINGS } from '../../lib/settings.js';
import { openaiStatus, availableModels } from '../../lib/providers/openai.js';
import { serperStatus } from '../../lib/providers/serper.js';
import { geminiStatus } from '../../lib/providers/gemini.js';
import { linkedinConfigured, orgScopesEnabled, apiVersion } from '../../lib/providers/linkedin.js';
import { enqueue, cancelJob, retryJob } from '../../lib/queue.js';
import { env } from '../../lib/env.js';

const router = express.Router();
router.use(...requireAuth, adminOnly);

router.get('/integrations', route(async (_req, res) => {
  const ffmpeg = spawnSync(env.ffmpegPath, ['-version'], { encoding: 'utf8', timeout: 5000 });
  const providers = await getSetting('providers');
  res.json({
    mode: env.providerMode,
    integrations: [
      { id: 'openai', name: 'OpenAI', purpose: 'Concepts, images, video scripts, profiles, summaries, classification', ...(await openaiStatus()) },
      { id: 'gemini', name: 'Google Gemini', purpose: 'Alternative AI image generation for posts', ...(await geminiStatus()) },
      { id: 'serper', name: 'Serper', purpose: 'Lead Finder web search', ...(await serperStatus()) },
      { id: 'linkedin', name: 'LinkedIn', purpose: 'OAuth sign-in and publishing (official API)', configured: linkedinConfigured(), approved: linkedinConfigured(), note: `API version ${apiVersion()} · company pages ${orgScopesEnabled() ? 'requested' : 'not requested (needs Community Management API)'}` },
      { id: 'smtp-imap', name: 'Customer mailboxes', purpose: 'Campaigns, replies and inbox sync', configured: true, approved: true, note: 'Configured per customer in Customers → Accounts' },
      { id: 'system-mail', name: 'Notification email', purpose: 'Email copies of notifications and password resets', configured: !!env.systemSmtpUrl && !!env.systemMailFrom, approved: true, note: env.systemSmtpUrl ? 'SYSTEM_SMTP_URL set' : 'Not set: notifications are in-app only' },
      { id: 'ffmpeg', name: 'FFmpeg', purpose: 'Video rendering', configured: ffmpeg.status === 0, approved: true, note: ffmpeg.status === 0 ? String(ffmpeg.stdout).split('\n')[0] : 'Not installed or FFMPEG_PATH is wrong' },
      { id: 'storage', name: 'Object storage', purpose: 'Logos, images, videos', configured: true, approved: true, note: process.env.CLOUDFLARE_R2_BUCKET ? 'Cloudflare R2' : process.env.AWS_S3_BUCKET ? 'S3' : `Local disk (${process.env.VOILA_STORAGE_DIR ?? './uploads'})` },
      { id: 'pexels', name: 'Pexels stock footage', purpose: 'Stock video (optional)', configured: !!env.pexelsKey, approved: providers.pexels.enabled, note: 'Disabled until a key and budget are approved' },
      { id: 'runway', name: 'Runway', purpose: 'Generative video (optional)', configured: !!env.runwayKey, approved: providers.runway.enabled, note: 'Disabled until a key and budget are approved' },
      { id: 'meta', name: 'Facebook and Instagram', purpose: 'Planned', configured: false, approved: false, note: 'Coming soon. Not part of this release.' },
      { id: 'linkedin-leads', name: 'LinkedIn Lead Sync', purpose: 'Native lead forms (optional)', configured: false, approved: false, note: 'Needs LinkedIn Lead Sync API approval. Hosted VoilaMark forms work without it.' },
    ],
    providers,
  });
}));

router.get('/models', route(async (_req, res) => {
  const p = await getSetting('providers');
  if (!p.openai.enabled && env.providerMode !== 'mock') return res.json({ models: [], note: 'Approve OpenAI first.' });
  res.json({ models: (await availableModels(true)).filter((m) => /^(gpt|o\d|chatgpt|dall|gpt-image)/.test(m)), preferences: await getSetting('models') });
}));

router.put('/providers', route(async (req, res) => {
  const body = parse(z.record(z.enum(['openai', 'gemini', 'serper', 'pexels', 'runway']), z.object({ enabled: z.boolean(), monthlyBudgetUsd: z.number().min(0).max(100000) })), req.body);
  const next = { ...(await getSetting('providers')), ...body } as typeof DEFAULT_SETTINGS.providers;
  await setSetting('providers', next);
  await audit(req, 'admin.providers_updated', { meta: body });
  res.json({ providers: next });
}));

router.put('/settings/:key(models|pricing|credits)', route(async (req, res) => {
  const key = req.params.key as 'models' | 'pricing' | 'credits';
  const schemas = {
    models: z.object({ text: z.array(z.string().max(80)).min(1).max(10), image: z.array(z.string().max(80)).min(1).max(10), geminiImage: z.array(z.string().max(80)).min(1).max(10) }),
    pricing: z.object({ text: z.object({ inputPerMTok: z.number().min(0), outputPerMTok: z.number().min(0) }), image: z.object({ low: z.number().min(0), medium: z.number().min(0), high: z.number().min(0) }), serperPerQuery: z.number().min(0), geminiImage: z.number().min(0) }),
    credits: z.object({ concepts: z.number().int().min(0), image: z.number().int().min(0), video: z.number().int().min(0), search: z.number().int().min(0), verify: z.number().int().min(0), email: z.number().int().min(0) }),
  };
  const value = parse(schemas[key], req.body);
  await setSetting(key, value as any);
  await audit(req, `admin.${key}_updated`, { meta: value });
  res.json({ [key]: value });
}));

router.get('/settings', route(async (_req, res) => {
  res.json({ models: await getSetting('models'), pricing: await getSetting('pricing'), credits: await getSetting('credits') });
}));

router.get('/usage', route(async (_req, res) => {
  const d = await db();
  const { start, end } = monthWindow();
  const rows = await d.usageLedger.groupBy({ by: ['customerId', 'kind'], where: { createdAt: { gte: start, lt: end }, status: { in: ['SETTLED', 'RESERVED'] } }, _sum: { credits: true, costMicroUsd: true, units: true } });
  const customers = await d.customer.findMany({ where: { status: { not: 'ARCHIVED' } }, select: { id: true, name: true, monthlyCredits: true, monthlyAiBudgetUsd: true, monthlySearchLimit: true, monthlyEmailLimit: true } });
  res.json({
    month: start.toISOString().slice(0, 7),
    customers: customers.map((c) => {
      const r = rows.filter((x) => x.customerId === c.id);
      const sum = (k: string | null, f: 'credits' | 'costMicroUsd' | 'units') => r.filter((x) => !k || x.kind === k || (k === 'AI' && x.kind.startsWith('AI_'))).reduce((t, x) => t + (x._sum[f] ?? 0), 0);
      return { ...c, creditsUsed: sum(null, 'credits'), aiSpendUsd: sum('AI', 'costMicroUsd') / 1e6, searches: sum('SEARCH', 'units'), emails: sum('EMAIL', 'units'), totalSpendUsd: sum(null, 'costMicroUsd') / 1e6 };
    }),
  });
}));

router.get('/audit', route(async (req, res) => {
  const d = await db();
  const where: any = {};
  if (req.query.customerId) where.customerId = String(req.query.customerId);
  if (req.query.action) where.action = { startsWith: String(req.query.action) };
  const rows = await d.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, take: Math.min(Number(req.query.limit) || 100, 500) });
  const users = await d.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.actorId).filter(Boolean))] as string[] } }, select: { id: true, name: true } });
  const customers = await d.customer.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.customerId).filter(Boolean))] as string[] } }, select: { id: true, name: true } });
  res.json({ entries: rows.map((r) => ({ ...r, ipHash: undefined, actor: users.find((u) => u.id === r.actorId)?.name ?? null, customer: customers.find((c) => c.id === r.customerId)?.name ?? null })) });
}));

router.get('/jobs', route(async (req, res) => {
  const d = await db();
  const status = req.query.status ? String(req.query.status).split(',') : ['QUEUED', 'RUNNING', 'DEAD'];
  const [jobs, counts] = await Promise.all([
    d.job.findMany({ where: { status: { in: status } }, orderBy: { createdAt: 'desc' }, take: 200, select: { id: true, type: true, customerId: true, status: true, attempts: true, maxAttempts: true, runAt: true, lastError: true, createdAt: true, finishedAt: true } }),
    d.job.groupBy({ by: ['status'], _count: true }),
  ]);
  res.json({ jobs, counts: Object.fromEntries(counts.map((c) => [c.status, c._count])) });
}));

router.post('/jobs/:id/:action(retry|cancel)', route(async (req, res) => {
  const ok = req.params.action === 'retry' ? await retryJob(req.params.id) : await cancelJob(req.params.id);
  await audit(req, `admin.job_${req.params.action}`, { entityType: 'job', entityId: req.params.id, meta: { ok } });
  res.json({ ok });
}));

router.post('/retention/run', route(async (req, res) => {
  await enqueue({ type: 'retention.purge', payload: {}, dedupeKey: `retention:manual:${Math.floor(Date.now() / 60_000)}`, maxAttempts: 1 });
  await audit(req, 'admin.retention_requested');
  res.status(202).json({ ok: true });
}));

export default router;
