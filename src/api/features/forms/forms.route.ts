/**
 * Enquiry form builder (staff). Each form gets an unguessable public URL: /f/{slug}.
 */
import express from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { db, parse, route, error, audit } from '../../lib/core.js';
import { requireAuth, staffOnly, actorOf, customerAccess, owned } from '../../lib/auth.js';
import { env } from '../../lib/env.js';

const router = express.Router();
router.use(...requireAuth);

export const STANDARD_FIELDS = [
  { key: 'fullName', type: 'text', label: 'Full name' },
  { key: 'company', type: 'text', label: 'Company name' },
  { key: 'email', type: 'email', label: 'Business email' },
  { key: 'phone', type: 'tel', label: 'Phone number' },
  { key: 'service', type: 'select', label: 'Required service' },
  { key: 'requirements', type: 'textarea', label: 'Project requirements' },
  { key: 'budget', type: 'select', label: 'Budget range' },
  { key: 'contactMethod', type: 'radio', label: 'Preferred contact method' },
] as const;

const fieldSchema = z.object({
  key: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]{1,40}$/),
  type: z.enum(['text', 'email', 'tel', 'textarea', 'select', 'radio']),
  label: z.string().trim().min(1).max(120),
  required: z.boolean().default(false),
  options: z.array(z.string().trim().min(1).max(80)).max(20).optional(),
  placeholder: z.string().max(120).optional(),
});

const formSchema = z.object({
  name: z.string().trim().min(2).max(120),
  campaign: z.string().trim().max(120).optional().nullable(),
  platform: z.enum(['LINKEDIN', 'WEBSITE', 'EMAIL', 'OTHER']).default('LINKEDIN'),
  headline: z.string().trim().min(3).max(160),
  intro: z.string().trim().max(600).optional().nullable(),
  fields: z.array(fieldSchema).min(1).max(20).refine((f) => f.some((x) => x.key === 'email' || x.key === 'phone'), 'Include an email or phone field so the customer can reply')
    .refine((f) => new Set(f.map((x) => x.key)).size === f.length, 'Field keys must be unique'),
  submitLabel: z.string().trim().min(2).max(40).default('Send enquiry'),
  successMessage: z.string().trim().min(3).max(300),
  consentText: z.string().trim().min(20).max(600),
  isActive: z.boolean().default(true),
});

const newSlug = () => crypto.randomBytes(8).toString('base64url').replace(/[-_]/g, '').slice(0, 10).toLowerCase();
const json = (f: any, submissions = 0) => ({ ...f, url: `${env.appBaseUrl}/f/${f.slug}`, submissions });

router.get('/', route(async (req, res) => {
  const a = actorOf(req);
  const customerId = String(req.query.customerId || '');
  await customerAccess(a, customerId);
  const d = await db();
  const forms = await d.enquiryForm.findMany({ where: { customerId }, orderBy: { createdAt: 'desc' } });
  const counts = await d.enquiry.groupBy({ by: ['formId'], where: { customerId, isDuplicate: false }, _count: true });
  res.json({ forms: forms.map((f) => json(f, counts.find((c) => c.formId === f.id)?._count ?? 0)), standardFields: STANDARD_FIELDS });
}));

router.post('/', staffOnly, route(async (req, res) => {
  const a = actorOf(req);
  const { customerId, ...body } = parse(formSchema.extend({ customerId: z.string() }), req.body);
  await customerAccess(a, customerId);
  const d = await db();
  if (!((await d.customer.findUniqueOrThrow({ where: { id: customerId } })).services as any)?.forms) throw error.conflict('Enquiry forms are not activated for this customer.');
  const form = await d.enquiryForm.create({ data: { customerId, ...body, fields: body.fields as any, slug: newSlug(), createdById: a.id } });
  await audit(req, 'form.created', { customerId, entityType: 'form', entityId: form.id });
  res.status(201).json({ form: json(form) });
}));

router.put('/:id', staffOnly, route(async (req, res) => {
  const a = actorOf(req);
  const body = parse(formSchema, req.body);
  const d = await db();
  const f = await owned(a, await d.enquiryForm.findUnique({ where: { id: req.params.id } }));
  const form = await d.enquiryForm.update({ where: { id: f.id }, data: { ...body, fields: body.fields as any } });
  await audit(req, 'form.updated', { customerId: f.customerId, entityType: 'form', entityId: f.id });
  res.json({ form: json(form) });
}));

router.post('/:id/active', staffOnly, route(async (req, res) => {
  const a = actorOf(req);
  const { isActive } = parse(z.object({ isActive: z.boolean() }), req.body);
  const d = await db();
  const f = await owned(a, await d.enquiryForm.findUnique({ where: { id: req.params.id } }));
  await d.enquiryForm.update({ where: { id: f.id }, data: { isActive } });
  res.json({ ok: true });
}));

export default router;
