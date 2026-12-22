/**
 * Customer workspaces: enrollment (5 steps), brand intelligence, team assignment, customer logins.
 *  - Enrolling customers, creating their logins and allocating credits: Super Admin.
 *  - Editing the profile of an assigned customer: Employee.
 *  - A customer user reads its own workspace through /api/customers/:id like everyone else; the
 *    tenant check returns 404 for any other workspace.
 */
import express from 'express';
import { z } from 'zod';
import { db, parse, route, error, audit, slugify, randomToken } from '../../lib/core.js';
import { auth, requireAuth, staffOnly, adminOnly, actorOf, customerAccess, visibleCustomerIds, revokeAllSessions } from '../../lib/auth.js';
import { passwordSchema, publicUser } from '../auth/auth.route.js';
import { enqueue } from '../../lib/queue.js';
import { assetUrl } from '../../lib/assets.js';
import { monthSpend } from '../../lib/usage.js';

const router = express.Router();
router.use(...requireAuth);

export const INDUSTRIES = ['Healthcare & clinics', 'Hospitals', 'Retail', 'Real estate', 'Education', 'Software & IT services', 'Recruitment & staffing', 'Manufacturing', 'Professional services', 'Hospitality', 'Finance & insurance', 'Logistics', 'Other'];

const services = z.object({
  content: z.boolean(), publishing: z.boolean(), forms: z.boolean(), discovery: z.boolean(), campaigns: z.boolean(),
}).partial();

const item = z.object({ name: z.string().min(1).max(120), description: z.string().max(600).default('') });
const strList = (max = 30) => z.array(z.string().trim().min(1).max(120)).max(max);

const businessSchema = z.object({
  name: z.string().trim().min(2).max(120),
  website: z.string().trim().url().max(300).or(z.literal('')).optional(),
  industry: z.string().trim().min(2).max(80),
  contactName: z.string().trim().max(120).optional(),
  contactEmail: z.string().trim().email().max(200).or(z.literal('')).optional(),
  contactPhone: z.string().trim().max(40).optional(),
  timezone: z.string().max(60).optional(),
});

const brandSchema = z.object({
  summary: z.string().max(3000).nullable().optional(),
  products: z.array(item).max(40).optional(),
  services: z.array(item).max(40).optional(),
  differentiators: strList(12).optional(),
  logoAssetId: z.string().nullable().optional(),
  colors: z.array(z.string().regex(/^#[0-9a-fA-F]{6}$/)).max(8).optional(),
  headingFont: z.string().max(60).optional(),
  bodyFont: z.string().max(60).optional(),
  visualStyles: strList(10).optional(),
  writingTone: z.string().max(200).nullable().optional(),
  objectives: strList(10).optional(),
  targetIndustries: strList().optional(),
  locations: strList().optional(),
  jobRoles: strList().optional(),
  companySizes: strList(8).optional(),
  requirements: strList().optional(),
  exclusions: strList().optional(),
  markReviewed: z.boolean().optional(),
});

const limitsSchema = z.object({
  services: services.optional(),
  monthlyCredits: z.number().int().min(0).max(100000).optional(),
  monthlyAiBudgetUsd: z.number().int().min(0).max(10000).optional(),
  monthlySearchLimit: z.number().int().min(0).max(10000).optional(),
  monthlyEmailLimit: z.number().int().min(0).max(100000).optional(),
  monthlyPostLimit: z.number().int().min(0).max(1000).optional(),
  retainEnquiryDays: z.number().int().min(30).max(3650).optional(),
  retainDiscoveryDays: z.number().int().min(7).max(3650).optional(),
});

async function uniqueSlug(name: string) {
  const d = await db();
  const base = slugify(name);
  for (let i = 0; i < 20; i++) {
    const s = i ? `${base}-${i + 1}` : base;
    if (!(await d.customer.findUnique({ where: { slug: s } }))) return s;
  }
  return `${base}-${randomToken(4).toLowerCase()}`;
}

router.get('/meta', staffOnly, (_req, res) => { res.json({ industries: INDUSTRIES }); });

router.get('/', staffOnly, route(async (req, res) => {
  const a = actorOf(req);
  const ids = await visibleCustomerIds(a);
  const d = await db();
  const customers = await d.customer.findMany({
    where: { ...(ids === 'ALL' ? {} : { id: { in: ids } }), ...(req.query.status ? { status: String(req.query.status) as any } : { status: { not: 'ARCHIVED' } }) },
    orderBy: { name: 'asc' },
    include: { brand: { select: { logoAssetId: true, colors: true } }, assignments: { include: { user: { select: { id: true, name: true } } } } },
  });
  const since = new Date(Date.now() - 30 * 86400_000);
  const cids = customers.map((c) => c.id);
  const [leads, scheduled, conns] = await Promise.all([
    d.lead.groupBy({ by: ['customerId'], where: { customerId: { in: cids }, createdAt: { gte: since } }, _count: true }),
    d.contentItem.groupBy({ by: ['customerId'], where: { customerId: { in: cids }, status: 'SCHEDULED' }, _count: true }),
    d.connection.findMany({ where: { customerId: { in: cids } }, select: { customerId: true, kind: true, status: true } }),
  ]);
  res.json({
    customers: customers.map((c) => ({
      id: c.id, name: c.name, slug: c.slug, industry: c.industry, website: c.website, status: c.status, onboardingStep: c.onboardingStep,
      logoUrl: assetUrl(c.brand?.logoAssetId), colors: c.brand?.colors ?? [],
      team: c.assignments.map((x) => ({ id: x.user.id, name: x.user.name, isLead: x.isLead })),
      leads30d: leads.find((l) => l.customerId === c.id)?._count ?? 0,
      scheduled: scheduled.find((s) => s.customerId === c.id)?._count ?? 0,
      connections: conns.filter((x) => x.customerId === c.id).map((x) => ({ kind: x.kind, status: x.status })),
    })),
  });
}));

router.post('/', adminOnly, route(async (req, res) => {
  const body = parse(businessSchema, req.body);
  const a = actorOf(req);
  const d = await db();
  const customer = await d.customer.create({
    data: {
      ...body, website: body.website || null, contactEmail: body.contactEmail || null,
      slug: await uniqueSlug(body.name), createdById: a.id, onboardingStep: 2,
      services: { content: true, publishing: true, forms: true, discovery: false, campaigns: false },
      brand: { create: {} },
    },
  });
  await audit(req, 'customer.enrolled', { customerId: customer.id, entityType: 'customer', entityId: customer.id });
  res.status(201).json({ customer });
}));

router.get('/:id', route(async (req, res) => {
  const a = actorOf(req);
  await customerAccess(a, req.params.id);
  const d = await db();
  const c = await d.customer.findUniqueOrThrow({
    where: { id: req.params.id },
    include: {
      brand: true,
      assignments: { include: { user: { select: { id: true, name: true, email: true } } } },
      users: { where: { role: 'CUSTOMER' }, select: { id: true, name: true, email: true, isActive: true, lastLoginAt: true } },
    },
  });
  const conns = await d.connection.findMany({ where: { customerId: c.id } });
  const usage = await monthSpend(c.id);
  const staff = a.role !== 'CUSTOMER';
  res.json({
    customer: {
      id: c.id, name: c.name, slug: c.slug, website: c.website, industry: c.industry, contactName: c.contactName, contactEmail: c.contactEmail,
      contactPhone: c.contactPhone, status: c.status, onboardingStep: c.onboardingStep, timezone: c.timezone, services: c.services,
      ...(staff ? {
        monthlyCredits: c.monthlyCredits, monthlyAiBudgetUsd: c.monthlyAiBudgetUsd, monthlySearchLimit: c.monthlySearchLimit,
        monthlyEmailLimit: c.monthlyEmailLimit, monthlyPostLimit: c.monthlyPostLimit, retainEnquiryDays: c.retainEnquiryDays, retainDiscoveryDays: c.retainDiscoveryDays,
        team: c.assignments.map((x) => ({ ...x.user, isLead: x.isLead })),
        logins: c.users,
      } : {}),
      createdAt: c.createdAt,
    },
    brand: c.brand ? { ...c.brand, logoUrl: assetUrl(c.brand.logoAssetId) } : null,
    connections: conns.map((x) => ({ kind: x.kind, status: x.status, account: x.account, label: x.label, scopes: x.scopes, expiresAt: x.expiresAt, lastCheckedAt: x.lastCheckedAt, lastError: x.lastError, meta: safeMeta(x.meta) })),
    usage: { creditsUsed: usage.credits, spendUsd: usage.micro / 1e6 },
  });
}));

export function safeMeta(meta: any) {
  const m = { ...(meta || {}) };
  delete m.password; delete m.accessToken; delete m.refreshToken;
  return m;
}

router.patch('/:id', staffOnly, route(async (req, res) => {
  const a = actorOf(req);
  await customerAccess(a, req.params.id);
  const body = parse(businessSchema.partial().extend({ onboardingStep: z.number().int().min(1).max(6).optional() }), req.body);
  const d = await db();
  const c = await d.customer.update({ where: { id: req.params.id }, data: { ...body, website: body.website === '' ? null : body.website, contactEmail: body.contactEmail === '' ? null : body.contactEmail } });
  await audit(req, 'customer.updated', { customerId: c.id, entityType: 'customer', entityId: c.id, meta: { fields: Object.keys(body) } });
  res.json({ customer: c });
}));

router.put('/:id/brand', staffOnly, route(async (req, res) => {
  const a = actorOf(req);
  await customerAccess(a, req.params.id);
  const { markReviewed, ...body } = parse(brandSchema, req.body);
  const d = await db();
  if (body.logoAssetId) {
    const logo = await d.asset.findFirst({ where: { id: body.logoAssetId, customerId: req.params.id } });
    if (!logo) throw error.badRequest('Logo not found in this workspace');
  }
  const brand = await d.brandProfile.upsert({
    where: { customerId: req.params.id },
    create: { customerId: req.params.id, ...(body as any), ...(markReviewed ? { reviewedAt: new Date(), reviewedById: a.id } : {}) },
    update: { ...(body as any), ...(markReviewed ? { reviewedAt: new Date(), reviewedById: a.id } : {}) },
  });
  await audit(req, 'customer.brand_updated', { customerId: req.params.id, entityType: 'brand', entityId: brand.id, meta: { fields: Object.keys(body), reviewed: !!markReviewed } });
  res.json({ brand: { ...brand, logoUrl: assetUrl(brand.logoAssetId) } });
}));

/** AI reads the customer's authorized website and drafts a business profile for an employee to review. */
router.post('/:id/analyze', staffOnly, route(async (req, res) => {
  const a = actorOf(req);
  await customerAccess(a, req.params.id);
  const d = await db();
  const c = await d.customer.findUniqueOrThrow({ where: { id: req.params.id } });
  if (!c.website) throw error.badRequest('Add the customer website first.');
  const { confirmAuthorized } = parse(z.object({ confirmAuthorized: z.literal(true, { errorMap: () => ({ message: 'Confirm that the customer authorized analysis of this website' }) }) }), req.body);
  const gen = await d.aiGeneration.create({ data: { customerId: c.id, kind: 'PROFILE', input: { website: c.website, confirmAuthorized }, createdById: a.id } });
  await enqueue({ type: 'brand.analyze', customerId: c.id, payload: { generationId: gen.id }, dedupeKey: `brand.analyze:${gen.id}`, maxAttempts: 2 });
  await audit(req, 'customer.website_analysis_requested', { customerId: c.id, entityType: 'ai_generation', entityId: gen.id });
  res.status(202).json({ generation: gen });
}));

router.get('/:id/analysis', staffOnly, route(async (req, res) => {
  const a = actorOf(req);
  await customerAccess(a, req.params.id);
  const d = await db();
  const gen = await d.aiGeneration.findFirst({ where: { customerId: req.params.id, kind: 'PROFILE' }, orderBy: { createdAt: 'desc' } });
  res.json({ generation: gen });
}));

router.put('/:id/limits', adminOnly, route(async (req, res) => {
  const body = parse(limitsSchema, req.body);
  const d = await db();
  const current = await d.customer.findUniqueOrThrow({ where: { id: req.params.id } });
  const c = await d.customer.update({ where: { id: req.params.id }, data: { ...body, services: body.services ? { ...(current.services as any), ...body.services } : undefined } });
  await audit(req, 'customer.limits_updated', { customerId: c.id, entityType: 'customer', entityId: c.id, meta: body });
  res.json({ customer: c });
}));

router.post('/:id/activate', adminOnly, route(async (req, res) => {
  const d = await db();
  const c = await d.customer.update({ where: { id: req.params.id }, data: { status: 'ACTIVE', onboardingStep: 6 } });
  await audit(req, 'customer.activated', { customerId: c.id, entityType: 'customer', entityId: c.id });
  res.json({ customer: c });
}));

router.post('/:id/status', adminOnly, route(async (req, res) => {
  const { status } = parse(z.object({ status: z.enum(['ACTIVE', 'PAUSED', 'ARCHIVED']) }), req.body);
  const d = await db();
  const c = await d.customer.update({ where: { id: req.params.id }, data: { status } });
  if (status !== 'ACTIVE') {
    const users = await d.user.findMany({ where: { customerId: c.id } });
    if (status === 'ARCHIVED') for (const u of users) await revokeAllSessions(u.id);
  }
  await audit(req, 'customer.status_changed', { customerId: c.id, entityType: 'customer', entityId: c.id, meta: { status } });
  res.json({ customer: c });
}));

router.put('/:id/team', adminOnly, route(async (req, res) => {
  const { members } = parse(z.object({ members: z.array(z.object({ userId: z.string(), isLead: z.boolean().default(false) })).max(20) }), req.body);
  const d = await db();
  await d.customer.findUniqueOrThrow({ where: { id: req.params.id } });
  const staff = await d.user.findMany({ where: { id: { in: members.map((m) => m.userId) }, role: { in: ['EMPLOYEE', 'SUPER_ADMIN'] }, isActive: true } });
  if (staff.length !== members.length) throw error.badRequest('Only active Voilacode staff can be assigned');
  const leadCount = members.filter((m) => m.isLead).length;
  if (leadCount > 1) throw error.badRequest('Choose one lead employee');
  await d.$transaction([
    d.customerAssignment.deleteMany({ where: { customerId: req.params.id } }),
    d.customerAssignment.createMany({ data: members.map((m, i) => ({ customerId: req.params.id, userId: m.userId, isLead: leadCount ? m.isLead : i === 0 })) }),
  ]);
  await audit(req, 'customer.team_updated', { customerId: req.params.id, entityType: 'customer', entityId: req.params.id, meta: { members } });
  res.json({ ok: true });
}));

router.post('/:id/logins', adminOnly, route(async (req, res) => {
  const body = parse(z.object({ name: z.string().min(1).max(120), email: z.string().email().max(200), password: passwordSchema }), req.body);
  const d = await db();
  await d.customer.findUniqueOrThrow({ where: { id: req.params.id } });
  const email = body.email.toLowerCase();
  if (await d.user.findUnique({ where: { email } })) throw error.conflict('A user with this email already exists.');
  const user = await d.user.create({ data: { name: body.name, email, role: 'CUSTOMER', customerId: req.params.id, passwordHash: await auth.hashPassword(body.password), passwordChangedAt: new Date() } });
  await audit(req, 'customer.login_created', { customerId: req.params.id, entityType: 'user', entityId: user.id });
  res.status(201).json({ user: publicUser(user) });
}));

router.patch('/:id/logins/:userId', adminOnly, route(async (req, res) => {
  const body = parse(z.object({ isActive: z.boolean().optional(), password: passwordSchema.optional() }), req.body);
  const d = await db();
  const u = await d.user.findFirst({ where: { id: req.params.userId, customerId: req.params.id, role: 'CUSTOMER' } });
  if (!u) throw error.notFound('Not found');
  const data: any = { isActive: body.isActive };
  if (body.password) { data.passwordHash = await auth.hashPassword(body.password); data.passwordChangedAt = new Date(); }
  await d.user.update({ where: { id: u.id }, data });
  await revokeAllSessions(u.id);
  await audit(req, 'customer.login_updated', { customerId: req.params.id, entityType: 'user', entityId: u.id, meta: { isActive: body.isActive, passwordReset: !!body.password } });
  res.json({ ok: true });
}));

export default router;
