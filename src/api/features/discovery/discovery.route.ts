/**
 * Lead Finder API: searches, raw results with sources, prospects with verification, schedules.
 */
import express from 'express';
import { z } from 'zod';
import { db, parse, route, error, audit, isEmail } from '../../lib/core.js';
import { requireAuth, staffOnly, adminOnly, actorOf, customerAccess, owned, scopeWhere } from '../../lib/auth.js';
import { enqueue } from '../../lib/queue.js';
import { checkEmail, registrableDomain } from '../../lib/verify.js';
import { serperStatus } from '../../lib/providers/serper.js';
import { isSuppressed } from '../../lib/unsubscribe.js';

const router = express.Router();
router.use(...requireAuth, staffOnly);

const filtersSchema = z.object({
  industry: z.string().trim().max(120).optional(),
  location: z.string().trim().max(120).optional(),
  businessType: z.string().trim().max(120).optional(),
  requirement: z.string().trim().max(240).optional(),
  freshnessDays: z.number().int().min(1).max(365).optional(),
  exclusions: z.array(z.string().trim().min(1).max(80)).max(20).default([]),
  maxQueries: z.number().int().min(1).max(5).default(3),
  country: z.string().length(2).optional(),
});

router.get('/providers', route(async (_req, res) => {
  res.json({
    providers: [
      { id: 'serper', name: 'Serper (Google Search API)', kind: 'Web search', ...(await serperStatus()), note: 'Publicly indexed pages, including public LinkedIn posts that Google indexes.' },
      { id: 'linkedin-search', name: 'LinkedIn native search', kind: 'LinkedIn', configured: false, approved: false, note: 'Not available. LinkedIn does not offer member or company search to this app; it requires a LinkedIn partner programme. The publishing connection is never used for discovery.' },
      { id: 'business-data', name: 'Licensed business-data provider', kind: 'Company data', configured: false, approved: false, note: 'Adapter ready for an authorized provider (e.g. company registries or B2B databases) once a contract and key exist.' },
    ],
  });
}));

router.post('/searches', route(async (req, res) => {
  const a = actorOf(req);
  const body = parse(z.object({ customerId: z.string(), mode: z.enum(['GENERAL', 'REQUIREMENT']), brief: z.string().trim().min(5).max(600), filters: filtersSchema.default({}) }), req.body);
  await customerAccess(a, body.customerId);
  const d = await db();
  const c = await d.customer.findUniqueOrThrow({ where: { id: body.customerId } });
  if (!(c.services as any)?.discovery) throw error.conflict('Prospect discovery is not activated for this customer.');
  const s = await d.discoverySearch.create({ data: { customerId: body.customerId, mode: body.mode, brief: body.brief, filters: body.filters, provider: 'serper', createdById: a.id } });
  await enqueue({ type: 'discovery.run', customerId: body.customerId, payload: { searchId: s.id }, dedupeKey: `discovery:${s.id}`, maxAttempts: 3 });
  await audit(req, 'discovery.started', { customerId: body.customerId, entityType: 'discovery_search', entityId: s.id, meta: { mode: body.mode } });
  res.status(202).json({ search: s });
}));

router.get('/searches', route(async (req, res) => {
  const a = actorOf(req);
  const where = await scopeWhere(a, (req.query.customerId as string) || null);
  const d = await db();
  res.json({ searches: await d.discoverySearch.findMany({ where, orderBy: { createdAt: 'desc' }, take: 50 }) });
}));

router.get('/searches/:id', route(async (req, res) => {
  const a = actorOf(req);
  const d = await db();
  const s = await owned(a, await d.discoverySearch.findUnique({ where: { id: req.params.id } }));
  const results = await d.discoveryResult.findMany({ where: { searchId: s.id }, orderBy: { position: 'asc' } });
  const prospects = await d.prospect.findMany({ where: { id: { in: results.map((r) => r.prospectId).filter(Boolean) as string[] } } });
  res.json({ search: s, results: results.map((r) => ({ ...r, prospect: prospects.find((p) => p.id === r.prospectId) ?? null })) });
}));

router.get('/prospects', route(async (req, res) => {
  const a = actorOf(req);
  const where: any = await scopeWhere(a, (req.query.customerId as string) || null);
  if (req.query.status) where.status = { in: String(req.query.status).split(',') };
  else where.status = { notIn: ['REJECTED'] };
  if (req.query.withEmail) where.emailStatus = 'VALID';
  const d = await db();
  const prospects = await d.prospect.findMany({ where, orderBy: [{ updatedAt: 'desc' }], take: 500 });
  res.json({ prospects });
}));

router.get('/prospects/:id', route(async (req, res) => {
  const a = actorOf(req);
  const d = await db();
  const p = await owned(a, await d.prospect.findUnique({ where: { id: req.params.id } }));
  const results = await d.discoveryResult.findMany({ where: { prospectId: p.id }, orderBy: { createdAt: 'desc' } });
  const campaigns = await d.campaignRecipient.findMany({ where: { prospectId: p.id }, include: { campaign: { select: { id: true, name: true, status: true } } } });
  res.json({ prospect: p, results, campaigns: campaigns.map((x) => ({ ...x.campaign, recipientStatus: x.status })) });
}));

/** A person completes or corrects verification (e.g. adds a contact found on the company website). */
router.patch('/prospects/:id', route(async (req, res) => {
  const a = actorOf(req);
  const body = parse(z.object({
    companyName: z.string().trim().max(160).optional(), website: z.string().url().optional(), personName: z.string().trim().max(120).nullable().optional(), personTitle: z.string().trim().max(120).nullable().optional(),
    email: z.string().trim().toLowerCase().refine(isEmail, 'Enter a valid email').nullable().optional(), emailSourceUrl: z.string().url().optional(), phone: z.string().max(40).nullable().optional(),
    requirement: z.string().max(400).nullable().optional(), status: z.enum(['VERIFIED', 'REJECTED', 'NEEDS_VERIFICATION']).optional(), rejectReason: z.string().max(200).optional(),
  }), req.body);
  const d = await db();
  const p = await owned(a, await d.prospect.findUnique({ where: { id: req.params.id } }));
  const data: any = { ...body };
  if (body.website) data.domain = registrableDomain(body.website);
  if (body.email) {
    if (!body.emailSourceUrl) throw error.badRequest('Add the public page where this email is published. Guessed addresses are not allowed.');
    if (await isSuppressed(p.customerId, body.email)) throw error.conflict('This address has unsubscribed or bounced.');
    const chk = await checkEmail(body.email, data.domain ?? p.domain);
    if (chk.status === 'INVALID') throw error.badRequest(`Email check failed: ${chk.reasons.join('; ')}`);
    data.emailStatus = chk.status;
    data.verification = { ...(p.verification as any), contact: { ok: chk.status === 'VALID', note: `${body.email} added by a person from ${body.emailSourceUrl} · ${chk.reasons.join('; ')}` } };
  }
  if (body.status === 'VERIFIED') {
    const email = body.email ?? p.email;
    const status = data.emailStatus ?? p.emailStatus;
    if (!email || !['VALID', 'RISKY'].includes(status)) throw error.badRequest('A verified prospect needs a checked business email.');
    data.verification = { ...(data.verification ?? p.verification as any), person: { ok: true, note: `Verified by ${a.name}` } };
  }
  const upd = await d.prospect.update({ where: { id: p.id }, data });
  await audit(req, 'prospect.updated', { customerId: p.customerId, entityType: 'prospect', entityId: p.id, meta: { fields: Object.keys(body) } });
  res.json({ prospect: upd });
}));

router.post('/prospects/:id/reverify', route(async (req, res) => {
  const a = actorOf(req);
  const d = await db();
  const p = await owned(a, await d.prospect.findUnique({ where: { id: req.params.id } }));
  const r = await d.discoveryResult.findFirst({ where: { prospectId: p.id }, orderBy: { createdAt: 'desc' } });
  if (!r) throw error.badRequest('No source result to verify again.');
  const run = String(Date.now()); // a new run is a new AI call; the first one is already settled
  await d.discoveryResult.update({ where: { id: r.id }, data: { prospectId: null } });
  await enqueue({ type: 'prospect.verify', customerId: p.customerId, payload: { resultId: r.id, run }, dedupeKey: `verify:${r.id}:${run}`, maxAttempts: 2 });
  res.status(202).json({ ok: true });
}));

/** Find founders and decision makers for chosen leads: one search each, only when a person asks. */
router.post('/prospects/find-people', route(async (req, res) => {
  const a = actorOf(req);
  const { ids } = parse(z.object({ ids: z.array(z.string()).min(1).max(10) }), req.body);
  const d = await db();
  let started = 0;
  for (const id of new Set(ids)) {
    const p = await owned(a, await d.prospect.findUnique({ where: { id } }));
    const v = (p.verification as any) ?? {};
    const waiting = v.people?.status === 'SEARCHING' && Date.now() - Date.parse(v.people.requestedAt) < 5 * 60_000;
    if (!p.companyName || waiting || p.status === 'SUPPRESSED') continue;
    const run = String(Date.now());
    await d.prospect.update({ where: { id: p.id }, data: { verification: { ...v, people: { items: [], ...v.people, status: 'SEARCHING', error: null, requestedAt: new Date().toISOString() } } } });
    await enqueue({ type: 'prospect.people', customerId: p.customerId, payload: { prospectId: p.id, run, userId: a.id }, dedupeKey: `people:${p.id}:${run}`, maxAttempts: 2 });
    await audit(req, 'prospect.people_requested', { customerId: p.customerId, entityType: 'prospect', entityId: p.id });
    started++;
  }
  if (!started) throw error.badRequest('These leads have no company name, or are already being searched.');
  res.status(202).json({ started });
}));

/* ---------- Schedules: created by staff, enabled only after Super Admin approval ---------- */
router.get('/schedules', route(async (req, res) => {
  const a = actorOf(req);
  const where = await scopeWhere(a, (req.query.customerId as string) || null);
  const d = await db();
  res.json({ schedules: await d.discoverySchedule.findMany({ where, orderBy: { createdAt: 'desc' } }) });
}));

router.post('/schedules', route(async (req, res) => {
  const a = actorOf(req);
  const body = parse(z.object({ customerId: z.string(), mode: z.enum(['GENERAL', 'REQUIREMENT']), brief: z.string().trim().min(5).max(600), filters: filtersSchema.default({}), cadence: z.enum(['DAILY', 'WEEKLY']), queriesPerRun: z.number().int().min(1).max(5).default(2) }), req.body);
  await customerAccess(a, body.customerId);
  const d = await db();
  const s = await d.discoverySchedule.create({ data: { ...body, enabled: false, createdById: a.id } });
  await audit(req, 'discovery.schedule_created', { customerId: body.customerId, entityType: 'discovery_schedule', entityId: s.id });
  res.status(201).json({ schedule: s });
}));

router.post('/schedules/:id/approve', adminOnly, route(async (req, res) => {
  const a = actorOf(req);
  const { enabled } = parse(z.object({ enabled: z.boolean() }), req.body);
  const d = await db();
  const s = await d.discoverySchedule.findUniqueOrThrow({ where: { id: req.params.id } });
  const upd = await d.discoverySchedule.update({ where: { id: s.id }, data: enabled ? { enabled: true, approvedById: a.id, approvedAt: new Date(), nextRunAt: new Date() } : { enabled: false } });
  await audit(req, enabled ? 'discovery.schedule_approved' : 'discovery.schedule_paused', { customerId: s.customerId, entityType: 'discovery_schedule', entityId: s.id });
  res.json({ schedule: upd });
}));

export default router;
