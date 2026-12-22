/**
 * Unified inbox: conversations for the workspaces the viewer may see. Employees and the customer's
 * own users can read and reply; the reply goes out through the customer's mailbox.
 */
import express from 'express';
import { z } from 'zod';
import { db, parse, route, error, audit, isEmail } from '../../lib/core.js';
import { requireAuth, actorOf, customerAccess, owned, scopeWhere } from '../../lib/auth.js';
import { enqueue } from '../../lib/queue.js';
import { applyClassification, sendFromMailbox } from '../../lib/inbox.js';
import { REPLY_CLASSES } from '../../lib/ai.js';

const router = express.Router();
router.use(...requireAuth);

router.get('/threads', route(async (req, res) => {
  const a = actorOf(req);
  const where: any = await scopeWhere(a, (req.query.customerId as string) || (a.role === 'CUSTOMER' ? a.customerId : null));
  const f = String(req.query.filter || 'all');
  if (f === 'unread') where.unread = true;
  else if (REPLY_CLASSES.includes(f.toUpperCase() as any)) where.classification = f.toUpperCase();
  else if (f === 'replies') where.messages = { some: { direction: 'IN' } };
  if (req.query.q) { const q = String(req.query.q); where.OR = [{ subject: { contains: q, mode: 'insensitive' } }, { contactEmail: { contains: q, mode: 'insensitive' } }, { contactName: { contains: q, mode: 'insensitive' } }]; }
  const d = await db();
  const threads = await d.emailThread.findMany({ where, orderBy: { lastMessageAt: 'desc' }, take: 200, include: { messages: { orderBy: { createdAt: 'desc' }, take: 1, select: { bodyText: true, direction: true, status: true } } } });
  const customers = await d.customer.findMany({ where: { id: { in: [...new Set(threads.map((t) => t.customerId))] } }, select: { id: true, name: true } });
  const counts = await d.emailThread.groupBy({ by: ['classification'], where: await scopeWhere(a, (req.query.customerId as string) || (a.role === 'CUSTOMER' ? a.customerId : null)), _count: true });
  res.json({
    threads: threads.map(({ messages, ...t }) => ({ ...t, preview: messages[0]?.bodyText.slice(0, 160) ?? '', lastDirection: messages[0]?.direction, lastStatus: messages[0]?.status, customerName: customers.find((c) => c.id === t.customerId)?.name })),
    counts: Object.fromEntries(counts.map((c) => [c.classification ?? 'NONE', c._count])),
  });
}));

router.get('/threads/:id', route(async (req, res) => {
  const a = actorOf(req);
  const d = await db();
  const t = await owned(a, await d.emailThread.findUnique({ where: { id: req.params.id } }));
  const [messages, lead, prospect, campaign, smtp] = await Promise.all([
    d.emailMessage.findMany({ where: { threadId: t.id }, orderBy: { createdAt: 'asc' } }),
    t.leadId ? d.lead.findUnique({ where: { id: t.leadId } }) : null,
    t.prospectId ? d.prospect.findUnique({ where: { id: t.prospectId } }) : null,
    t.campaignId ? d.campaign.findUnique({ where: { id: t.campaignId }, select: { id: true, name: true, status: true } }) : null,
    d.connection.findUnique({ where: { customerId_kind: { customerId: t.customerId, kind: 'SMTP' } } }),
  ]);
  const suggestion = lead ? (await d.leadActivity.findFirst({ where: { leadId: lead.id, kind: 'SYSTEM', body: { startsWith: 'AI summary' } }, orderBy: { createdAt: 'desc' } }))?.meta as any : null;
  res.json({
    thread: t, messages: messages.map(({ idempotencyKey, imapUid, ...m }) => m), lead, campaign,
    prospect: prospect ? { id: prospect.id, companyName: prospect.companyName, website: prospect.website, requirement: prospect.requirement, personName: prospect.personName, personTitle: prospect.personTitle, fitScore: prospect.fitScore, intentScore: prospect.intentScore, evidence: prospect.evidence } : null,
    mailbox: smtp ? { status: smtp.status, account: smtp.account } : null,
    suggestedReply: suggestion?.suggestedReply ?? null,
  });
}));

router.post('/threads/:id/read', route(async (req, res) => {
  const a = actorOf(req);
  const d = await db();
  const t = await owned(a, await d.emailThread.findUnique({ where: { id: req.params.id } }));
  await d.emailThread.update({ where: { id: t.id }, data: { unread: false } });
  res.json({ ok: true });
}));

router.post('/threads/:id/reply', route(async (req, res) => {
  const a = actorOf(req);
  const { body, requestId } = parse(z.object({ body: z.string().trim().min(2).max(10000), requestId: z.string().min(8).max(64) }), req.body);
  const d = await db();
  const t = await owned(a, await d.emailThread.findUnique({ where: { id: req.params.id } }));
  const subject = /^re:/i.test(t.subject) ? t.subject : `Re: ${t.subject}`;
  try {
    const msg = await sendFromMailbox({ customerId: t.customerId, threadId: t.id, leadId: t.leadId, to: t.contactEmail, subject, body, sentById: a.id, requestId });
    await audit(req, 'inbox.reply_sent', { customerId: t.customerId, entityType: 'thread', entityId: t.id, meta: { status: msg.status } });
    res.status(msg.status === 'SENT' ? 201 : 202).json({ message: msg });
  } catch (e: any) { if (e.statusCode === 409) throw error.conflict(e.message); throw e; }
}));

/** First email to a lead (e.g. answering a new enquiry from the Leads drawer). */
router.post('/compose', route(async (req, res) => {
  const a = actorOf(req);
  const b = parse(z.object({ leadId: z.string(), subject: z.string().trim().min(2).max(200), body: z.string().trim().min(2).max(10000), requestId: z.string().min(8).max(64) }), req.body);
  const d = await db();
  const lead = await owned(a, await d.lead.findUnique({ where: { id: b.leadId } }));
  if (!lead.email || !isEmail(lead.email)) throw error.badRequest('This lead has no email address.');
  const existing = await d.emailThread.findFirst({ where: { customerId: lead.customerId, contactEmail: lead.email }, orderBy: { lastMessageAt: 'desc' } });
  try {
    const msg = await sendFromMailbox({ customerId: lead.customerId, threadId: existing?.id, leadId: lead.id, to: lead.email, subject: b.subject, body: b.body, sentById: a.id, requestId: b.requestId });
    if (existing && !existing.leadId) await d.emailThread.update({ where: { id: existing.id }, data: { leadId: lead.id } });
    await audit(req, 'lead.email_sent', { customerId: lead.customerId, entityType: 'lead', entityId: lead.id, meta: { status: msg.status } });
    res.status(msg.status === 'SENT' ? 201 : 202).json({ message: msg });
  } catch (e: any) { if (e.statusCode === 409) throw error.conflict(e.message); throw e; }
}));

router.post('/threads/:id/classify', route(async (req, res) => {
  const a = actorOf(req);
  const { classification } = parse(z.object({ classification: z.enum(REPLY_CLASSES) }), req.body);
  const d = await db();
  const t = await owned(a, await d.emailThread.findUnique({ where: { id: req.params.id } }));
  await applyClassification(t.id, classification, 'PERSON', undefined, a.id);
  res.json({ ok: true });
}));

router.post('/sync', route(async (req, res) => {
  const a = actorOf(req);
  const { customerId } = parse(z.object({ customerId: z.string() }), req.body);
  await customerAccess(a, customerId);
  await enqueue({ type: 'inbox.sync', customerId, payload: {}, dedupeKey: `imap:${customerId}:manual:${Math.floor(Date.now() / 20_000)}`, maxAttempts: 1 });
  res.status(202).json({ ok: true });
}));

export default router;
