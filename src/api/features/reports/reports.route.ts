/**
 * Reports: real figures only, computed from records in the selected period and workspace.
 * Customers see their own workspace; provider costs are shown to Voilacode staff only.
 */
import express from 'express';
import { db, route, monthWindow } from '../../lib/core.js';
import { requireAuth, actorOf, scopeWhere } from '../../lib/auth.js';

const router = express.Router();
router.use(...requireAuth);

const DAY = 86400_000;

router.get('/', route(async (req, res) => {
  const a = actorOf(req);
  const where: any = await scopeWhere(a, (req.query.customerId as string) || (a.role === 'CUSTOMER' ? a.customerId : null));
  const days = Math.min(Math.max(Number(req.query.days) || 30, 7), 365);
  const to = new Date();
  const from = new Date(to.getTime() - days * DAY);
  const inRange = { gte: from, lte: to };
  const d = await db();

  const [created, scheduled, published, approvedEv, failed, metricsRows,
    submissions, byForm, byPlatform, inboundQualified,
    discovered, verified, sent, replies, interested,
    meetings, proposals, won, lost, wonValue,
    usage] = await Promise.all([
    d.contentItem.count({ where: { ...where, createdAt: inRange } }),
    d.contentItem.count({ where: { ...where, status: 'SCHEDULED' } }),
    d.contentItem.count({ where: { ...where, status: 'PUBLISHED', publishedAt: inRange } }),
    d.contentEvent.count({ where: { ...where, action: 'APPROVED', createdAt: inRange } }),
    d.contentItem.count({ where: { ...where, status: { in: ['FAILED', 'UNCERTAIN'] }, updatedAt: inRange } }),
    d.contentItem.findMany({ where: { ...where, status: 'PUBLISHED', publishedAt: inRange, metricsAt: { not: null } }, select: { metrics: true } }),
    d.enquiry.count({ where: { ...where, isDuplicate: false, createdAt: inRange } }),
    d.enquiry.groupBy({ by: ['formId'], where: { ...where, isDuplicate: false, createdAt: inRange }, _count: true }),
    d.enquiry.groupBy({ by: ['platform'], where: { ...where, isDuplicate: false, createdAt: inRange }, _count: true }),
    d.lead.count({ where: { ...where, source: 'INBOUND_FORM', qualifiedAt: inRange } }),
    d.prospect.count({ where: { ...where, createdAt: inRange, status: { not: 'REJECTED' } } }),
    d.prospect.count({ where: { ...where, updatedAt: inRange, status: { in: ['VERIFIED', 'IN_CAMPAIGN', 'REPLIED', 'INTERESTED', 'CONVERTED'] } } }),
    d.emailMessage.count({ where: { ...where, direction: 'OUT', campaignId: { not: null }, status: 'SENT', sentAt: inRange } }),
    d.emailMessage.count({ where: { ...where, direction: 'IN', campaignId: undefined, thread: { campaignId: { not: null } }, receivedAt: inRange } }),
    d.lead.count({ where: { ...where, source: 'OUTBOUND_EMAIL', createdAt: inRange } }),
    d.task.count({ where: { ...where, kind: 'MEETING', dueAt: inRange } }),
    d.leadActivity.count({ where: { ...where, kind: 'STAGE', body: { contains: 'to Proposal' }, createdAt: inRange } }),
    d.lead.count({ where: { ...where, stage: 'WON', closedAt: inRange } }),
    d.lead.count({ where: { ...where, stage: 'LOST', closedAt: inRange } }),
    d.lead.aggregate({ where: { ...where, stage: 'WON', closedAt: inRange }, _sum: { dealValue: true } }),
    d.usageLedger.groupBy({ by: ['kind'], where: { ...where, createdAt: inRange, status: { in: ['SETTLED', 'RESERVED'] } }, _sum: { credits: true, costMicroUsd: true, units: true }, _count: true }),
  ]);

  const forms = await d.enquiryForm.findMany({ where: { id: { in: byForm.map((f) => f.formId) } }, select: { id: true, name: true, campaign: true } });
  const likes = metricsRows.reduce((t, r) => t + ((r.metrics as any)?.likes ?? 0), 0);
  const comments = metricsRows.reduce((t, r) => t + ((r.metrics as any)?.comments ?? 0), 0);

  // Weekly series (enquiries and published posts) for the trend chart.
  const weeks = Math.min(Math.ceil(days / 7), 26);
  const start = new Date(to.getTime() - weeks * 7 * DAY);
  const [enqRows, pubRows] = await Promise.all([
    d.enquiry.findMany({ where: { ...where, isDuplicate: false, createdAt: { gte: start } }, select: { createdAt: true } }),
    d.contentItem.findMany({ where: { ...where, status: 'PUBLISHED', publishedAt: { gte: start } }, select: { publishedAt: true } }),
  ]);
  const series = Array.from({ length: weeks }, (_, i) => {
    const s = new Date(start.getTime() + i * 7 * DAY); const e = new Date(s.getTime() + 7 * DAY);
    return { week: s.toISOString().slice(0, 10), enquiries: enqRows.filter((r) => r.createdAt >= s && r.createdAt < e).length, published: pubRows.filter((r) => r.publishedAt! >= s && r.publishedAt! < e).length };
  });

  // Allowance for the current month (single customer only).
  let allowance: any = null;
  if (typeof where.customerId === 'string') {
    const c = await d.customer.findUnique({ where: { id: where.customerId } });
    const { start: ms, end: me } = monthWindow();
    const m = await d.usageLedger.aggregate({ where: { customerId: where.customerId, createdAt: { gte: ms, lt: me }, status: { in: ['SETTLED', 'RESERVED'] } }, _sum: { credits: true, costMicroUsd: true } });
    const ai = await d.usageLedger.aggregate({ where: { customerId: where.customerId, kind: { startsWith: 'AI_' }, createdAt: { gte: ms, lt: me }, status: { in: ['SETTLED', 'RESERVED'] } }, _sum: { costMicroUsd: true } });
    allowance = { credits: c?.monthlyCredits ?? 0, creditsUsed: m._sum.credits ?? 0, ...(a.role !== 'CUSTOMER' ? { aiBudgetUsd: c?.monthlyAiBudgetUsd ?? 0, aiSpendUsd: (ai._sum.costMicroUsd ?? 0) / 1e6 } : {}) };
  }

  const staff = a.role !== 'CUSTOMER';
  res.json({
    period: { from, to, days },
    marketing: { created, scheduled, published, approved: approvedEv, failed, engagement: metricsRows.length ? { likes, comments, posts: metricsRows.length } : null },
    inbound: { submissions, qualified: inboundQualified, byForm: byForm.map((f) => ({ name: forms.find((x) => x.id === f.formId)?.name ?? 'Form', campaign: forms.find((x) => x.id === f.formId)?.campaign, count: f._count })).sort((x, y) => y.count - x.count), byPlatform: byPlatform.map((p) => ({ platform: p.platform ?? 'UNKNOWN', count: p._count })) },
    outbound: { discovered, verified, sent, replies, interested },
    sales: { meetings, proposals, won, lost, revenue: wonValue._sum.dealValue ?? 0 },
    ai: {
      byKind: usage.map((u) => ({ kind: u.kind, operations: u._count, units: u._sum.units ?? 0, credits: u._sum.credits ?? 0, ...(staff ? { costUsd: (u._sum.costMicroUsd ?? 0) / 1e6 } : {}) })),
      credits: usage.reduce((t, u) => t + (u._sum.credits ?? 0), 0),
      ...(staff ? { costUsd: usage.reduce((t, u) => t + (u._sum.costMicroUsd ?? 0), 0) / 1e6 } : {}),
      allowance,
    },
    series,
  });
}));

export default router;
