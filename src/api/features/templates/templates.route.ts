/**
 * Email template library: shared Voilacode templates plus customer-specific ones.
 */
import express from 'express';
import { z } from 'zod';
import { db, parse, route, error, audit } from '../../lib/core.js';
import { requireAuth, staffOnly, actorOf, customerAccess, owned } from '../../lib/auth.js';
import { LIBRARY, unknownVariables, VARIABLES } from '../../lib/email-render.js';

const router = express.Router();
router.use(...requireAuth, staffOnly);

const step = z.object({ delayDays: z.number().int().min(1).max(60), subject: z.string().trim().min(1).max(200), body: z.string().trim().min(10).max(6000) });
const schema = z.object({
  name: z.string().trim().min(2).max(120), industry: z.string().max(80).nullable().optional(), purpose: z.string().max(160).nullable().optional(),
  subject: z.string().trim().min(1).max(200), body: z.string().trim().min(10).max(6000), followUps: z.array(step).max(4).default([]),
}).superRefine((v, ctx) => {
  const bad = unknownVariables([v.subject, v.body, ...v.followUps.flatMap((f) => [f.subject, f.body])].join(' '));
  if (bad.length) ctx.addIssue({ code: 'custom', message: `Unknown variable: {{${bad[0]}}}. Use ${VARIABLES.map((x) => `{{${x}}}`).join(', ')}` });
});

async function ensureLibrary() {
  const d = await db();
  if (await d.emailTemplate.count({ where: { customerId: null } })) return;
  await d.emailTemplate.createMany({ data: LIBRARY.map((t) => ({ ...t, customerId: null, followUps: t.followUps })) });
}

router.get('/', route(async (req, res) => {
  const a = actorOf(req);
  const customerId = (req.query.customerId as string) || null;
  if (customerId) await customerAccess(a, customerId);
  await ensureLibrary();
  const d = await db();
  const templates = await d.emailTemplate.findMany({ where: { OR: [{ customerId: null }, ...(customerId ? [{ customerId }] : [])] }, orderBy: [{ customerId: 'desc' }, { name: 'asc' }] });
  res.json({ templates, variables: VARIABLES });
}));

router.post('/', route(async (req, res) => {
  const a = actorOf(req);
  const { customerId, ...body } = parse(schema.and(z.object({ customerId: z.string().nullable().optional() })), req.body) as any;
  if (customerId) await customerAccess(a, customerId);
  else if (a.role !== 'SUPER_ADMIN') throw error.forbidden('Only a Super Admin can add shared library templates.');
  const d = await db();
  const t = await d.emailTemplate.create({ data: { ...body, customerId: customerId ?? null, createdById: a.id } });
  await audit(req, 'template.created', { customerId, entityType: 'template', entityId: t.id });
  res.status(201).json({ template: t });
}));

router.put('/:id', route(async (req, res) => {
  const a = actorOf(req);
  const body = parse(schema, req.body);
  const d = await db();
  const t = await d.emailTemplate.findUnique({ where: { id: req.params.id } });
  if (!t) throw error.notFound('Not found');
  if (t.customerId) await customerAccess(a, t.customerId); else if (a.role !== 'SUPER_ADMIN') throw error.forbidden('Only a Super Admin can edit library templates. Save a copy for the customer instead.');
  res.json({ template: await d.emailTemplate.update({ where: { id: t.id }, data: body as any }) });
}));

router.delete('/:id', route(async (req, res) => {
  const a = actorOf(req);
  const d = await db();
  const t = await d.emailTemplate.findUnique({ where: { id: req.params.id } });
  if (!t) throw error.notFound('Not found');
  if (t.customerId) await owned(a, t as any); else if (a.role !== 'SUPER_ADMIN') throw error.forbidden('Only a Super Admin can remove library templates.');
  await d.emailTemplate.delete({ where: { id: t.id } });
  res.json({ ok: true });
}));

export default router;
