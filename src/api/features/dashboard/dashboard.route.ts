/**
 * Dashboard data: only real counts from the database, scoped to what the viewer may see.
 */
import express from 'express';
import { db, route } from '../../lib/core.js';
import { requireAuth, staffOnly, actorOf, scopeWhere, requireRole } from '../../lib/auth.js';

const router = express.Router();
router.use(...requireAuth);

const DAY = 86400_000;

async function summary(where: { customerId: any }) {
  const d = await db();
  const now = new Date();
  const week = new Date(now.getTime() + 7 * DAY);
  const since = new Date(now.getTime() - 7 * DAY);
  const [scheduled, newEnquiries, qualified, awaiting, approvals, meetings, failedPosts] = await Promise.all([
    d.contentItem.count({ where: { ...where, status: 'SCHEDULED', scheduledAt: { gte: now, lte: week } } }),
    d.lead.count({ where: { ...where, source: 'INBOUND_FORM', stage: 'NEW_ENQUIRY', createdAt: { gte: since } } }),
    d.lead.count({ where: { ...where, stage: { in: ['QUALIFIED', 'MEETING', 'PROPOSAL', 'NEGOTIATION'] } } }),
    d.emailThread.count({ where: { ...where, unread: true } }),
    d.contentItem.count({ where: { ...where, status: 'IN_REVIEW' } }),
    d.task.findMany({ where: { ...where, kind: 'MEETING', completedAt: null, dueAt: { gte: now, lte: new Date(now.getTime() + 14 * DAY) } }, orderBy: { dueAt: 'asc' }, take: 6, include: { lead: { select: { id: true, name: true, company: true } } } }),
    d.contentItem.count({ where: { ...where, status: { in: ['FAILED', 'UNCERTAIN'] } } }),
  ]);
  return { scheduled, newEnquiries, qualified, awaiting, approvals, meetings, failedPosts };
}

router.get('/agency', staffOnly, route(async (req, res) => {
  const a = actorOf(req);
  const where = await scopeWhere(a, (req.query.customerId as string) || null);
  const d = await db();
  const custWhere = where.customerId?.in ? { id: { in: where.customerId.in } } : where.customerId?.not !== undefined ? {} : { id: where.customerId };
  const [activeCustomers, s, verifyQueue, draftCampaigns, overdue, expiredConnections, enquiries, events, customers] = await Promise.all([
    d.customer.count({ where: { ...custWhere, status: 'ACTIVE' } }),
    summary(where),
    d.prospect.count({ where: { ...where, status: 'NEEDS_VERIFICATION' } }),
    d.campaign.count({ where: { ...where, status: 'DRAFT' } }),
    d.task.count({ where: { ...where, completedAt: null, kind: 'FOLLOW_UP', dueAt: { lt: new Date() } } }),
    d.connection.findMany({ where: { ...where, status: { in: ['EXPIRED', 'ERROR'] } }, select: { customerId: true, kind: true, status: true } }),
    d.lead.findMany({ where: { ...where, source: 'INBOUND_FORM' }, orderBy: { createdAt: 'desc' }, take: 5, select: { id: true, name: true, company: true, requirement: true, customerId: true, createdAt: true, stage: true, aiCategory: true } }),
    d.auditLog.findMany({ where: { ...where, action: { in: ['content.approved', 'content.published', 'content.publish_failed', 'enquiry.received', 'campaign.approved', 'lead.stage_changed', 'customer.enrolled', 'inbox.reply_received', 'discovery.completed', 'content.submitted'] } }, orderBy: { createdAt: 'desc' }, take: 12 }),
    d.customer.findMany({ where: custWhere, select: { id: true, name: true } }),
  ]);
  const names = Object.fromEntries(customers.map((c) => [c.id, c.name]));
  const actorIds = [...new Set(events.map((e) => e.actorId).filter(Boolean))] as string[];
  const actors = await d.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, name: true } });
  const actorName = Object.fromEntries(actors.map((u) => [u.id, u.name]));

  const attention: Array<{ kind: string; label: string; count: number; link: string }> = [];
  if (s.approvals) attention.push({ kind: 'approvals', label: 'Posts waiting for customer approval', count: s.approvals, link: '/marketing?tab=approvals' });
  if (s.failedPosts) attention.push({ kind: 'failed', label: 'Posts that failed or need a publishing check', count: s.failedPosts, link: '/marketing?tab=calendar' });
  if (s.newEnquiries) attention.push({ kind: 'enquiries', label: 'New enquiries to review', count: s.newEnquiries, link: '/crm?view=enquiries' });
  if (s.awaiting) attention.push({ kind: 'replies', label: 'Replies waiting for a response', count: s.awaiting, link: '/inbox' });
  if (verifyQueue) attention.push({ kind: 'verify', label: 'Prospects waiting for verification', count: verifyQueue, link: '/lead-finder?tab=queue' });
  if (draftCampaigns) attention.push({ kind: 'campaigns', label: 'Campaigns not yet approved', count: draftCampaigns, link: '/campaigns' });
  if (overdue) attention.push({ kind: 'overdue', label: 'Overdue follow-ups', count: overdue, link: '/crm' });
  for (const c of expiredConnections) attention.push({ kind: 'connection', label: `${names[c.customerId] ?? 'A customer'}: ${c.kind === 'LINKEDIN' ? 'LinkedIn' : c.kind} connection needs attention`, count: 1, link: `/customers/${c.customerId}?tab=connections` });

  res.json({
    metrics: {
      activeCustomers, scheduled: s.scheduled, newEnquiries: s.newEnquiries, qualified: s.qualified,
      awaiting: s.awaiting, approvals: s.approvals, meetings: s.meetings.length,
    },
    meetings: s.meetings.map((m) => ({ id: m.id, title: m.title, dueAt: m.dueAt, customer: names[m.customerId], lead: m.lead })),
    attention,
    enquiries: enquiries.map((e) => ({ ...e, customer: names[e.customerId] })),
    activity: events.map((e) => ({ id: e.id, action: e.action, at: e.createdAt, customer: e.customerId ? names[e.customerId] : null, actor: e.actorId ? actorName[e.actorId] ?? null : null, meta: e.meta })),
  });
}));

router.get('/portal', requireRole('CUSTOMER'), route(async (req, res) => {
  const a = actorOf(req);
  const where = await scopeWhere(a, a.customerId);
  const d = await db();
  const now = new Date();
  const [s, upcoming, recentLeads, published30, wonValue] = await Promise.all([
    summary(where),
    d.contentItem.findMany({ where: { ...where, status: { in: ['SCHEDULED', 'IN_REVIEW'] } }, orderBy: [{ scheduledAt: 'asc' }], take: 5, select: { id: true, title: true, status: true, scheduledAt: true, caption: true, mediaAssetIds: true } }),
    d.lead.findMany({ where: { ...where, stage: { notIn: ['WON', 'LOST'] } }, orderBy: { updatedAt: 'desc' }, take: 6, select: { id: true, name: true, company: true, requirement: true, stage: true, source: true, createdAt: true, aiCategory: true } }),
    d.contentItem.count({ where: { ...where, status: 'PUBLISHED', publishedAt: { gte: new Date(now.getTime() - 30 * DAY) } } }),
    d.lead.aggregate({ where: { ...where, stage: 'WON', closedAt: { gte: new Date(now.getTime() - 90 * DAY) } }, _sum: { dealValue: true }, _count: true }),
  ]);
  res.json({
    metrics: { newEnquiries: s.newEnquiries, qualified: s.qualified, awaiting: s.awaiting, approvals: s.approvals, scheduled: s.scheduled, published30, won90: wonValue._count, wonValue90: wonValue._sum.dealValue ?? 0 },
    meetings: s.meetings.map((m) => ({ id: m.id, title: m.title, dueAt: m.dueAt, lead: m.lead })),
    upcoming: upcoming.map((u) => ({ ...u, thumbUrl: u.mediaAssetIds[0] ? `/api/assets/${u.mediaAssetIds[0]}/file` : null })),
    leads: recentLeads,
  });
}));

export default router;
