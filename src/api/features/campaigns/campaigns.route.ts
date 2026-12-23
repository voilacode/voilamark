/**
 * Email campaigns in five steps: customer → verified prospects → template → review and schedule →
 * approve. Approval freezes the exact subject and body of every email for every recipient; the
 * worker sends only those frozen versions, so AI can never change approved content.
 */
import express from 'express';
import { senderFor } from '../../lib/sender.js';
import crypto from 'node:crypto';
import { z } from 'zod';
import { db, parse, route, error, audit } from '../../lib/core.js';
import { requireAuth, staffOnly, actorOf, customerAccess, owned, scopeWhere } from '../../lib/auth.js';
import { enqueue } from '../../lib/queue.js';
import { render, firstName, unknownVariables } from '../../lib/email-render.js';
import { isSuppressed } from '../../lib/unsubscribe.js';
import { notifyUsers, customerAudience } from '../../lib/notify.js';

const router = express.Router();
router.use(...requireAuth, staffOnly);

const stepSchema = z.object({ delayDays: z.number().int().min(0).max(60), subject: z.string().trim().min(1).max(200), body: z.string().trim().min(10).max(6000) });

export const approvalHashOf = (steps: unknown, drafts: unknown) => crypto.createHash('sha256').update(JSON.stringify([steps, drafts])).digest('hex').slice(0, 32);

async function loadDraft(a: any, id: string) {
  const d = await db();
  const c = await owned(a, await d.campaign.findUnique({ where: { id } }));
  if (c.status !== 'DRAFT') throw error.conflict('An approved campaign cannot be changed. Stop it and create a new one.');
  return c;
}

router.get('/', route(async (req, res) => {
  const a = actorOf(req);
  const where = await scopeWhere(a, (req.query.customerId as string) || null);
  const d = await db();
  const campaigns = await d.campaign.findMany({ where, orderBy: { updatedAt: 'desc' }, take: 200 });
  const ids = campaigns.map((c) => c.id);
  const [byStatus, sent, customers] = await Promise.all([
    d.campaignRecipient.groupBy({ by: ['campaignId', 'status'], where: { campaignId: { in: ids } }, _count: true }),
    d.emailMessage.groupBy({ by: ['campaignId'], where: { campaignId: { in: ids }, direction: 'OUT', status: 'SENT' }, _count: true }),
    d.customer.findMany({ where: { id: { in: [...new Set(campaigns.map((c) => c.customerId))] } }, select: { id: true, name: true } }),
  ]);
  res.json({
    campaigns: campaigns.map((c) => {
      const rs = byStatus.filter((x) => x.campaignId === c.id);
      const n = (s: string[]) => rs.filter((x) => s.includes(x.status)).reduce((t, x) => t + x._count, 0);
      return { ...c, customerName: customers.find((x) => x.id === c.customerId)?.name, recipients: rs.reduce((t, x) => t + x._count, 0), sent: sent.find((x) => x.campaignId === c.id)?._count ?? 0, replied: n(['REPLIED']), bounced: n(['BOUNCED']), unsubscribed: n(['UNSUBSCRIBED']) };
    }),
  });
}));

router.post('/', route(async (req, res) => {
  const a = actorOf(req);
  const { customerId, name } = parse(z.object({ customerId: z.string(), name: z.string().trim().min(2).max(120) }), req.body);
  await customerAccess(a, customerId);
  const d = await db();
  const cust = await d.customer.findUniqueOrThrow({ where: { id: customerId } });
  if (!(cust.services as any)?.campaigns) throw error.conflict('Email campaigns are not activated for this customer.');
  const c = await d.campaign.create({ data: { customerId, name, timezone: cust.timezone, createdById: a.id } });
  res.status(201).json({ campaign: c });
}));

router.get('/:id', route(async (req, res) => {
  const a = actorOf(req);
  const d = await db();
  const c = await owned(a, await d.campaign.findUnique({ where: { id: req.params.id } }));
  const recipients = await d.campaignRecipient.findMany({ where: { campaignId: c.id }, orderBy: { createdAt: 'asc' } });
  const prospects = await d.prospect.findMany({ where: { id: { in: recipients.map((r) => r.prospectId) } }, select: { id: true, companyName: true, personName: true, personTitle: true, requirement: true, fitScore: true, intentScore: true } });
  const messages = await d.emailMessage.findMany({ where: { campaignId: c.id }, orderBy: { createdAt: 'desc' }, take: 300, select: { id: true, recipientId: true, step: true, direction: true, toAddr: true, fromAddr: true, subject: true, status: true, error: true, sentAt: true, receivedAt: true, createdAt: true, providerResponse: true, threadId: true } });
  const smtp = await d.connection.findUnique({ where: { customerId_kind: { customerId: c.customerId, kind: 'SMTP' } } });
  const imap = await d.connection.findUnique({ where: { customerId_kind: { customerId: c.customerId, kind: 'IMAP' } } });
  res.json({
    campaign: c,
    recipients: recipients.map((r) => ({ ...r, prospect: prospects.find((p) => p.id === r.prospectId) ?? null })),
    messages,
    mailbox: { smtp: smtp ? { status: smtp.status, account: smtp.account } : null, imap: imap ? { status: imap.status, account: imap.account } : null },
    approvalCurrent: !!c.approvedHash && c.approvedHash === approvalHashOf(c.steps, recipients.map((r) => [r.id, r.drafts])),
  });
}));

/* Step 3: template and sequence; step 4: schedule settings */
router.put('/:id', route(async (req, res) => {
  const a = actorOf(req);
  const body = parse(z.object({
    name: z.string().trim().min(2).max(120).optional(), templateId: z.string().nullable().optional(), steps: z.array(stepSchema).min(1).max(5).optional(),
    personalization: z.enum(['FIXED', 'AI_PREPARED']).optional(), startAt: z.string().datetime({ offset: true }).nullable().optional(),
    dailyLimit: z.number().int().min(1).max(500).optional(), quietStartHour: z.number().int().min(0).max(23).optional(), quietEndHour: z.number().int().min(0).max(23).optional(),
    sendWeekends: z.boolean().optional(), timezone: z.string().max(60).optional(),
  }), req.body);
  const c = await loadDraft(a, req.params.id);
  if (body.steps) {
    const bad = unknownVariables(body.steps.map((s) => `${s.subject} ${s.body}`).join(' '));
    if (bad.length) throw error.badRequest(`Unknown variable {{${bad[0]}}}`);
    body.steps[0].delayDays = 0;
  }
  if (body.timezone) { try { new Intl.DateTimeFormat('en', { timeZone: body.timezone }); } catch { throw error.badRequest('Unknown time zone'); } }
  const d = await db();
  const data: any = { ...body, startAt: body.startAt === undefined ? undefined : body.startAt ? new Date(body.startAt) : null };
  if (body.steps || body.personalization) {
    await d.campaignRecipient.updateMany({ where: { campaignId: c.id }, data: { drafts: [] } }); // content changed: drafts must be prepared again
  }
  res.json({ campaign: await d.campaign.update({ where: { id: c.id }, data }) });
}));

/* Step 2: choose verified prospects (only checked business emails, never suppressed) */
router.put('/:id/recipients', route(async (req, res) => {
  const a = actorOf(req);
  const { prospectIds } = parse(z.object({ prospectIds: z.array(z.string()).max(1000) }), req.body);
  const c = await loadDraft(a, req.params.id);
  const d = await db();
  const prospects = await d.prospect.findMany({ where: { id: { in: prospectIds }, customerId: c.customerId } });
  const skipped: Array<{ id: string; reason: string }> = [];
  const eligible: typeof prospects = [];
  for (const p of prospects) {
    if (!['VERIFIED', 'IN_CAMPAIGN'].includes(p.status)) { skipped.push({ id: p.id, reason: 'Not verified' }); continue; }
    if (!p.email || p.emailStatus !== 'VALID') { skipped.push({ id: p.id, reason: 'No checked business email' }); continue; }
    if (await isSuppressed(c.customerId, p.email)) { skipped.push({ id: p.id, reason: 'Unsubscribed or bounced' }); continue; }
    const active = await d.campaignRecipient.findFirst({ where: { customerId: c.customerId, email: p.email, campaignId: { not: c.id }, status: { in: ['PENDING', 'ACTIVE'] } } });
    if (active) { skipped.push({ id: p.id, reason: 'Already in another active campaign' }); continue; }
    eligible.push(p);
  }
  for (const id of prospectIds.filter((x) => !prospects.some((p) => p.id === x))) skipped.push({ id, reason: 'Not found in this workspace' });
  await d.$transaction([
    d.campaignRecipient.deleteMany({ where: { campaignId: c.id, prospectId: { notIn: eligible.map((p) => p.id) } } }),
    ...eligible.map((p) => d.campaignRecipient.upsert({
      where: { campaignId_prospectId: { campaignId: c.id, prospectId: p.id } },
      create: { customerId: c.customerId, campaignId: c.id, prospectId: p.id, email: p.email!.toLowerCase(), name: p.personName, variables: {} },
      update: {},
    })),
  ]);
  res.json({ added: eligible.length, skipped });
}));

/* Step 4: prepare the exact emails (variables filled from verified data; optional AI opening, generated now and frozen at approval) */
router.post('/:id/prepare', route(async (req, res) => {
  const a = actorOf(req);
  const c = await loadDraft(a, req.params.id);
  const steps = c.steps as Array<{ delayDays: number; subject: string; body: string }>;
  if (!steps.length) throw error.badRequest('Choose a template first.');
  const d = await db();
  const recipients = await d.campaignRecipient.findMany({ where: { campaignId: c.id } });
  if (!recipients.length) throw error.badRequest('Add verified prospects first.');
  if (c.personalization === 'AI_PREPARED') {
    for (const r of recipients) await enqueue({ type: 'campaign.personalize', customerId: c.customerId, payload: { recipientId: r.id }, dedupeKey: `personalize:${r.id}:${crypto.createHash('md5').update(JSON.stringify(steps)).digest('hex')}`, maxAttempts: 2 });
    return res.status(202).json({ queued: recipients.length });
  }
  await prepareFixed(c.id);
  res.json({ prepared: recipients.length });
}));

export async function prepareFixed(campaignId: string, openings: Record<string, string> = {}) {
  const d = await db();
  const c = await d.campaign.findUniqueOrThrow({ where: { id: campaignId } });
  const cust = await d.customer.findUniqueOrThrow({ where: { id: c.customerId } });
  const brand = await d.brandProfile.findUnique({ where: { customerId: c.customerId } });
  const smtp = await d.connection.findUnique({ where: { customerId_kind: { customerId: c.customerId, kind: 'SMTP' } } });
  const steps = c.steps as Array<{ delayDays: number; subject: string; body: string }>;
  const service = ((brand?.services as any[]) ?? [])[0]?.name ?? null;
  const recipients = await d.campaignRecipient.findMany({ where: { campaignId } });
  const prospects = await d.prospect.findMany({ where: { id: { in: recipients.map((r) => r.prospectId) } } });
  for (const r of recipients) {
    const p = prospects.find((x) => x.id === r.prospectId)!;
    const vars = { firstName: firstName(p.personName), name: p.personName, company: p.companyName, requirement: p.requirement, service, customerName: cust.name, senderName: (smtp?.meta as any)?.fromName || cust.contactName || cust.name, opening: openings[r.id] ?? (r.variables as any)?.opening ?? '' };
    const drafts = steps.map((s) => ({ subject: render(s.subject, vars).slice(0, 200), body: render(s.body, vars) }));
    await d.campaignRecipient.update({ where: { id: r.id }, data: { variables: vars, drafts } });
  }
}

/* Step 5: approve. Freezes content, checks the mailbox, and starts at the scheduled time. */
router.post('/:id/approve', route(async (req, res) => {
  const a = actorOf(req);
  const c = await loadDraft(a, req.params.id);
  const d = await db();
  const recipients = await d.campaignRecipient.findMany({ where: { campaignId: c.id } });
  if (!recipients.length) throw error.badRequest('Add verified prospects first.');
  if (recipients.some((r) => !(r.drafts as any[]).length)) throw error.badRequest('Prepare and review the emails before approving.');
  const smtp = await d.connection.findUnique({ where: { customerId_kind: { customerId: c.customerId, kind: 'SMTP' } } });
  try { await senderFor(c.customerId); } catch (e: any) { throw error.conflict(e.message); }
  void smtp;
  const startAt = c.startAt && c.startAt > new Date() ? c.startAt : new Date();
  const hash = approvalHashOf(c.steps, recipients.map((r) => [r.id, r.drafts]));
  const r = await d.campaign.updateMany({ where: { id: c.id, status: 'DRAFT' }, data: { status: 'RUNNING', approvedAt: new Date(), approvedById: a.id, approvedHash: hash, startAt } });
  if (!r.count) throw error.conflict('This campaign changed; reload and try again.');
  await d.campaignRecipient.updateMany({ where: { campaignId: c.id, status: 'PENDING' }, data: { status: 'ACTIVE', nextStep: 0, nextSendAt: startAt } });
  await d.prospect.updateMany({ where: { id: { in: recipients.map((x) => x.prospectId) }, status: 'VERIFIED' }, data: { status: 'IN_CAMPAIGN' } });
  await audit(req, 'campaign.approved', { customerId: c.customerId, entityType: 'campaign', entityId: c.id, meta: { name: c.name, recipients: recipients.length, steps: (c.steps as any[]).length, hash } });
  const { customerUsers } = await customerAudience(c.customerId);
  await notifyUsers(customerUsers, { customerId: c.customerId, kind: 'CAMPAIGN', title: `Outreach campaign approved: ${c.name}`, body: `${recipients.length} verified prospects, starting ${startAt.toDateString()}.`, link: '/portal/inbox' });
  res.json({ ok: true, startAt });
}));

router.post('/:id/:action(pause|resume|stop)', route(async (req, res) => {
  const a = actorOf(req);
  const d = await db();
  const c = await owned(a, await d.campaign.findUnique({ where: { id: req.params.id } }));
  const action = req.params.action;
  const from = action === 'pause' ? ['RUNNING'] : action === 'resume' ? ['PAUSED'] : ['RUNNING', 'PAUSED', 'APPROVED'];
  const to = action === 'pause' ? 'PAUSED' : action === 'resume' ? 'RUNNING' : 'STOPPED';
  const r = await d.campaign.updateMany({ where: { id: c.id, status: { in: from } }, data: { status: to } });
  if (!r.count) throw error.conflict(`Cannot ${action} a ${c.status.toLowerCase()} campaign.`);
  if (action === 'stop') {
    await d.campaignRecipient.updateMany({ where: { campaignId: c.id, status: { in: ['PENDING', 'ACTIVE'] } }, data: { status: 'STOPPED', nextSendAt: null } });
    await d.job.updateMany({ where: { type: 'campaign.send', status: 'QUEUED', payload: { path: ['campaignId'], equals: c.id } }, data: { status: 'CANCELLED', finishedAt: new Date() } });
  }
  await audit(req, `campaign.${action}`, { customerId: c.customerId, entityType: 'campaign', entityId: c.id });
  res.json({ ok: true });
}));

export default router;
