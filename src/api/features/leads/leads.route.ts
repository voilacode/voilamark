/**
 * Leads and the sales pipeline: New Enquiry → Qualified → Meeting → Proposal → Negotiation → Won / Lost.
 * Customers manage their own leads; assigned employees help. A lead becomes Qualified only when a
 * person confirms the business requirement.
 */
import express from 'express';
import { z } from 'zod';
import type { LeadStage } from '@prisma/client';
import { db, parse, route, error, audit, isEmail } from '../../lib/core.js';
import { requireAuth, actorOf, customerAccess, owned, scopeWhere } from '../../lib/auth.js';

const router = express.Router();
router.use(...requireAuth);

export const STAGES: LeadStage[] = ['NEW_ENQUIRY', 'QUALIFIED', 'MEETING', 'PROPOSAL', 'NEGOTIATION', 'WON', 'LOST'];

async function listWhere(req: express.Request) {
  const a = actorOf(req);
  const where: any = await scopeWhere(a, (req.query.customerId as string) || (a.role === 'CUSTOMER' ? a.customerId : null));
  if (req.query.stage) where.stage = { in: String(req.query.stage).split(',') };
  if (req.query.source) where.source = { in: String(req.query.source).split(',') };
  if (req.query.view === 'enquiries') { where.source = 'INBOUND_FORM'; where.stage = where.stage ?? 'NEW_ENQUIRY'; }
  if (req.query.q) { const q = String(req.query.q); where.OR = [{ name: { contains: q, mode: 'insensitive' } }, { company: { contains: q, mode: 'insensitive' } }, { email: { contains: q, mode: 'insensitive' } }, { requirement: { contains: q, mode: 'insensitive' } }]; }
  return where;
}

async function decorate(leads: any[]) {
  const d = await db();
  const users = await d.user.findMany({ where: { id: { in: [...new Set(leads.map((l) => l.assignedToId).filter(Boolean))] } }, select: { id: true, name: true } });
  const customers = await d.customer.findMany({ where: { id: { in: [...new Set(leads.map((l) => l.customerId))] } }, select: { id: true, name: true } });
  return leads.map((l) => ({ ...l, assignedTo: users.find((u) => u.id === l.assignedToId) ?? null, customerName: customers.find((c) => c.id === l.customerId)?.name }));
}

router.get('/', route(async (req, res) => {
  const d = await db();
  const leads = await d.lead.findMany({ where: await listWhere(req), orderBy: [{ createdAt: 'desc' }], take: 500 });
  res.json({ leads: await decorate(leads) });
}));

router.get('/pipeline', route(async (req, res) => {
  const d = await db();
  const where = await listWhere(req);
  const leads = await d.lead.findMany({ where: { ...where, OR: [{ stage: { notIn: ['WON', 'LOST'] } }, { closedAt: { gte: new Date(Date.now() - 90 * 86400_000) } }] }, orderBy: [{ position: 'asc' }, { updatedAt: 'desc' }], take: 1000 });
  const dec = await decorate(leads);
  res.json({ stages: STAGES.map((s) => { const items = dec.filter((l) => l.stage === s); return { stage: s, count: items.length, value: items.reduce((t, l) => t + (l.dealValue ?? 0), 0), leads: items }; }) });
}));

router.post('/', route(async (req, res) => {
  const a = actorOf(req);
  const b = parse(z.object({ customerId: z.string().optional(), name: z.string().trim().min(1).max(160), company: z.string().max(160).optional(), email: z.string().trim().toLowerCase().refine(isEmail, 'Invalid email').optional(), phone: z.string().max(40).optional(), requirement: z.string().max(2000).optional() }), req.body);
  const customerId = a.role === 'CUSTOMER' ? a.customerId! : b.customerId;
  await customerAccess(a, customerId);
  const d = await db();
  const { customerId: _c, ...data } = b;
  const lead = await d.lead.create({ data: { ...data, customerId: customerId!, source: 'MANUAL', stage: 'NEW_ENQUIRY', assignedToId: a.role === 'CUSTOMER' ? null : a.id } });
  await d.leadActivity.create({ data: { customerId: customerId!, leadId: lead.id, kind: 'SYSTEM', body: `Lead added by ${a.name}`, actorId: a.id } });
  res.status(201).json({ lead });
}));

router.get('/:id', route(async (req, res) => {
  const a = actorOf(req);
  const d = await db();
  const lead = await owned(a, await d.lead.findUnique({ where: { id: req.params.id } }));
  const [activities, tasks, enquiries, threads, prospect] = await Promise.all([
    d.leadActivity.findMany({ where: { leadId: lead.id }, orderBy: { createdAt: 'desc' }, take: 100 }),
    d.task.findMany({ where: { leadId: lead.id }, orderBy: [{ completedAt: 'asc' }, { dueAt: 'asc' }] }),
    d.enquiry.findMany({ where: { leadId: lead.id }, orderBy: { createdAt: 'asc' } }),
    d.emailThread.findMany({ where: { customerId: lead.customerId, OR: [{ leadId: lead.id }, ...(lead.email ? [{ contactEmail: lead.email }] : [])] }, orderBy: { lastMessageAt: 'desc' }, include: { messages: { orderBy: { createdAt: 'asc' }, select: { id: true, direction: true, subject: true, bodyText: true, status: true, sentAt: true, receivedAt: true, createdAt: true, fromAddr: true } } } }),
    lead.prospectId ? d.prospect.findUnique({ where: { id: lead.prospectId }, select: { id: true, companyName: true, website: true, evidence: true, fitScore: true, intentScore: true, confidenceScore: true } }) : null,
  ]);
  const forms = await d.enquiryForm.findMany({ where: { id: { in: enquiries.map((e) => e.formId) } }, select: { id: true, name: true, fields: true } });
  const people = await d.user.findMany({ where: { id: { in: [...new Set([...activities.map((x) => x.actorId), lead.assignedToId].filter(Boolean) as string[])] } }, select: { id: true, name: true, role: true } });
  const team = a.role === 'CUSTOMER' ? [] : await d.customerAssignment.findMany({ where: { customerId: lead.customerId }, include: { user: { select: { id: true, name: true } } } });
  const smtp = await d.connection.findUnique({ where: { customerId_kind: { customerId: lead.customerId, kind: 'SMTP' } } });
  res.json({
    lead: (await decorate([lead]))[0],
    activities: activities.map((x) => ({ ...x, actor: people.find((p) => p.id === x.actorId) ?? null })),
    tasks,
    enquiries: enquiries.filter((e) => !e.isDuplicate).map(({ ipHash, userAgent, dedupeHash, ...e }) => ({ ...e, form: forms.find((f) => f.id === e.formId) ?? null })),
    threads,
    prospect,
    team: team.map((t) => t.user),
    mailbox: smtp ? { status: smtp.status, account: smtp.account } : null,
  });
}));

router.patch('/:id', route(async (req, res) => {
  const a = actorOf(req);
  const b = parse(z.object({
    name: z.string().trim().min(1).max(160).optional(), company: z.string().max(160).nullable().optional(), title: z.string().max(120).nullable().optional(),
    email: z.string().trim().toLowerCase().refine(isEmail, 'Invalid email').nullable().optional(), phone: z.string().max(40).nullable().optional(),
    requirement: z.string().max(2000).nullable().optional(), dealValue: z.number().int().min(0).max(1e10).nullable().optional(), currency: z.string().length(3).optional(),
    nextFollowUpAt: z.string().datetime({ offset: true }).nullable().optional(), assignedToId: z.string().nullable().optional(),
  }), req.body);
  const d = await db();
  const lead = await owned(a, await d.lead.findUnique({ where: { id: req.params.id } }));
  if (b.assignedToId) {
    if (a.role === 'CUSTOMER') throw error.forbidden('Assignment is managed by Voilacode.');
    if (!(await d.customerAssignment.findUnique({ where: { customerId_userId: { customerId: lead.customerId, userId: b.assignedToId } } }))) throw error.badRequest('Assign someone from this customer\'s team');
  }
  const upd = await d.lead.update({ where: { id: lead.id }, data: { ...b, nextFollowUpAt: b.nextFollowUpAt === undefined ? undefined : b.nextFollowUpAt ? new Date(b.nextFollowUpAt) : null } });
  if (b.dealValue !== undefined && b.dealValue !== lead.dealValue) await d.leadActivity.create({ data: { customerId: lead.customerId, leadId: lead.id, kind: 'SYSTEM', body: `Estimated deal value set to ${b.dealValue ?? 'none'} ${upd.currency}`, actorId: a.id } });
  res.json({ lead: upd });
}));

router.post('/:id/stage', route(async (req, res) => {
  const a = actorOf(req);
  const b = parse(z.object({ stage: z.enum(STAGES as [LeadStage, ...LeadStage[]]), requirementConfirmed: z.boolean().optional(), lostReason: z.string().trim().max(300).optional(), position: z.number().int().min(0).optional() }), req.body);
  const d = await db();
  const lead = await owned(a, await d.lead.findUnique({ where: { id: req.params.id } }));
  const order = STAGES.indexOf(b.stage);
  if (b.stage !== 'LOST' && b.stage !== 'NEW_ENQUIRY' && !lead.qualifiedAt) {
    if (!b.requirementConfirmed) throw error.badRequest('Confirm the business requirement before qualifying this lead.');
    if (!lead.requirement?.trim()) throw error.badRequest('Record the requirement before qualifying this lead.');
  }
  if (b.stage === 'LOST' && !b.lostReason) throw error.badRequest('Add a short reason the deal was lost.');
  const data: any = { stage: b.stage, position: b.position ?? 0 };
  if (order >= 1 && b.stage !== 'LOST' && !lead.qualifiedAt) { data.qualifiedAt = new Date(); }
  if (b.stage === 'WON' || b.stage === 'LOST') data.closedAt = new Date(); else data.closedAt = null;
  if (b.stage === 'LOST') data.lostReason = b.lostReason;
  const upd = await d.lead.update({ where: { id: lead.id }, data });
  if (lead.stage !== b.stage) {
    await d.leadActivity.create({ data: { customerId: lead.customerId, leadId: lead.id, kind: 'STAGE', body: `Moved from ${label(lead.stage)} to ${label(b.stage)}${b.lostReason ? `: ${b.lostReason}` : ''}`, actorId: a.id } });
    await audit(req, 'lead.stage_changed', { customerId: lead.customerId, entityType: 'lead', entityId: lead.id, meta: { name: lead.name, from: lead.stage, stage: b.stage } });
    if (lead.prospectId && order >= 1) await d.prospect.update({ where: { id: lead.prospectId }, data: { status: 'CONVERTED' } }).catch(() => {});
  }
  res.json({ lead: upd });
}));

const label = (s: string) => s.replace('_', ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());

router.post('/:id/notes', route(async (req, res) => {
  const a = actorOf(req);
  const { body, kind } = parse(z.object({ body: z.string().trim().min(1).max(4000), kind: z.enum(['NOTE', 'CALL']).default('NOTE') }), req.body);
  const d = await db();
  const lead = await owned(a, await d.lead.findUnique({ where: { id: req.params.id } }));
  const act = await d.leadActivity.create({ data: { customerId: lead.customerId, leadId: lead.id, kind, body, actorId: a.id } });
  if (kind === 'CALL') await d.lead.update({ where: { id: lead.id }, data: { lastContactAt: new Date() } });
  res.status(201).json({ activity: act });
}));

router.post('/:id/tasks', route(async (req, res) => {
  const a = actorOf(req);
  const b = parse(z.object({ kind: z.enum(['FOLLOW_UP', 'MEETING']), title: z.string().trim().min(2).max(200), dueAt: z.string().datetime({ offset: true }), durationMin: z.number().int().min(5).max(480).optional(), location: z.string().max(300).optional() }), req.body);
  const d = await db();
  const lead = await owned(a, await d.lead.findUnique({ where: { id: req.params.id } }));
  const t = await d.task.create({ data: { customerId: lead.customerId, leadId: lead.id, ...b, dueAt: new Date(b.dueAt), assignedToId: a.id, createdById: a.id } });
  await d.leadActivity.create({ data: { customerId: lead.customerId, leadId: lead.id, kind: b.kind === 'MEETING' ? 'MEETING' : 'TASK', body: `${b.kind === 'MEETING' ? 'Meeting scheduled' : 'Follow-up'}: ${b.title} · ${new Date(b.dueAt).toUTCString()}`, actorId: a.id } });
  const next = await d.task.findFirst({ where: { leadId: lead.id, completedAt: null }, orderBy: { dueAt: 'asc' } });
  await d.lead.update({ where: { id: lead.id }, data: { nextFollowUpAt: next?.dueAt ?? null, ...(b.kind === 'MEETING' && ['NEW_ENQUIRY', 'QUALIFIED'].includes(lead.stage) && lead.qualifiedAt ? { stage: 'MEETING' } : {}) } });
  res.status(201).json({ task: t });
}));

router.patch('/tasks/:taskId', route(async (req, res) => {
  const a = actorOf(req);
  const { completed } = parse(z.object({ completed: z.boolean() }), req.body);
  const d = await db();
  const t = await owned(a, await d.task.findUnique({ where: { id: req.params.taskId } }));
  await d.task.update({ where: { id: t.id }, data: { completedAt: completed ? new Date() : null } });
  if (t.leadId) {
    const next = await d.task.findFirst({ where: { leadId: t.leadId, completedAt: null }, orderBy: { dueAt: 'asc' } });
    await d.lead.update({ where: { id: t.leadId }, data: { nextFollowUpAt: next?.dueAt ?? null } });
  }
  res.json({ ok: true });
}));

/** Calendar invitation (.ics) for a meeting, to add to any calendar. */
router.get('/tasks/:taskId/ics', route(async (req, res) => {
  const a = actorOf(req);
  const d = await db();
  const t = await owned(a, await d.task.findUnique({ where: { id: req.params.taskId } }));
  const lead = t.leadId ? await d.lead.findUnique({ where: { id: t.leadId } }) : null;
  const f = (x: Date) => x.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const end = new Date(t.dueAt.getTime() + (t.durationMin ?? 30) * 60_000);
  const esc = (s: string) => s.replace(/[\\,;]/g, (c) => `\\${c}`).replace(/\n/g, '\\n');
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//VoilaMark//EN', 'BEGIN:VEVENT', `UID:${t.id}@voilamark`, `DTSTAMP:${f(new Date())}`, `DTSTART:${f(t.dueAt)}`, `DTEND:${f(end)}`, `SUMMARY:${esc(t.title)}`, `DESCRIPTION:${esc(lead ? `${lead.name}${lead.company ? `, ${lead.company}` : ''}\n${lead.email ?? ''} ${lead.phone ?? ''}` : '')}`, ...(t.location ? [`LOCATION:${esc(t.location)}`] : []), 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="meeting.ics"`);
  res.end(ics);
}));

/** Privacy: erase a lead's personal data on request (the record stays, anonymised, for reporting). */
router.post('/:id/erase', route(async (req, res) => {
  const a = actorOf(req);
  const d = await db();
  const lead = await owned(a, await d.lead.findUnique({ where: { id: req.params.id } }));
  if (a.role === 'EMPLOYEE') throw error.forbidden('Ask the customer or a Super Admin to erase personal data.');
  await d.$transaction([
    d.lead.update({ where: { id: lead.id }, data: { name: 'Erased contact', email: null, phone: null, title: null, aiSummary: null } }),
    d.enquiry.updateMany({ where: { leadId: lead.id }, data: { data: {}, ipHash: null, userAgent: null } }),
    d.leadActivity.updateMany({ where: { leadId: lead.id, kind: { in: ['NOTE', 'CALL', 'ENQUIRY'] } }, data: { body: '[erased]' } }),
    ...(lead.email ? [d.emailMessage.updateMany({ where: { customerId: lead.customerId, OR: [{ toAddr: lead.email }, { fromAddr: lead.email }] }, data: { bodyText: '[erased]' } })] : []),
  ]);
  await audit(req, 'lead.personal_data_erased', { customerId: lead.customerId, entityType: 'lead', entityId: lead.id });
  res.json({ ok: true });
}));

export default router;
