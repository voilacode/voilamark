/**
 * Marketing content: AI concepts → editable drafts → customer approval → schedule → publish.
 *
 * Approval is bound to a hash of what was approved (caption, hashtags, media). Any later edit to
 * those fields returns the item to Draft, so a changed post can never go out on an old approval.
 */
import express from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import type { ContentItem, ContentStatus } from '@prisma/client';
import { db, parse, route, error, audit } from '../../lib/core.js';
import { requireAuth, staffOnly, actorOf, customerAccess, owned, scopeWhere, type Actor } from '../../lib/auth.js';
import { enqueue } from '../../lib/queue.js';
import { assetUrl } from '../../lib/assets.js';
import { notifyUsers, customerAudience } from '../../lib/notify.js';
import { isPubliclyReachable } from '../../lib/assets.js';
import { env } from '../../lib/env.js';

const router = express.Router();
router.use(...requireAuth);

export const CONTENT_TYPES = ['LINKEDIN_POST', 'CAROUSEL', 'PRODUCT_PROMOTION', 'ANNOUNCEMENT', 'EDUCATIONAL', 'ADVERTISEMENT', 'VIDEO', 'CUSTOM'] as const;

/** One publish job per item and scheduled time; rescheduling creates a new job. */
export const publishJobKey = (id: string, at: Date) => `publish:${id}:${at.getTime()}`;

export const PLATFORMS = ['LINKEDIN', 'FACEBOOK', 'INSTAGRAM'] as const;
export type PublishPlatform = typeof PLATFORMS[number];
export const PLATFORM_NAME: Record<string, string> = { LINKEDIN: 'LinkedIn', FACEBOOK: 'Facebook', INSTAGRAM: 'Instagram' };

/** Binds the approved content. The platform is included (except LinkedIn, so older approvals stay valid). */
export const approvalHash = (c: Pick<ContentItem, 'caption' | 'hashtags' | 'mediaAssetIds' | 'headline' | 'ctaUrl'> & { platform?: string | null }) =>
  crypto.createHash('sha256').update(JSON.stringify([c.caption, c.hashtags, c.mediaAssetIds, c.headline ?? '', c.ctaUrl ?? '', ...(c.platform && c.platform !== 'LINKEDIN' ? [c.platform] : [])])).digest('hex').slice(0, 32);

/** Media rules per platform: returns a reason the post cannot be published there, or null. */
export function mediaProblem(platform: string, media: Array<{ mime: string; meta?: any }>, forPublish = false): string | null {
  const videos = media.filter((x) => x.mime.startsWith('video/'));
  const images = media.filter((x) => !x.mime.startsWith('video/') && !x.meta?.poster);
  const name = PLATFORM_NAME[platform] ?? platform;
  if (videos.length > 1) return `A ${name} post can carry one video.`;
  if (videos.length && images.length) return `${name} posts carry either one video or several images, not both.`;
  if (platform === 'LINKEDIN' && images.length > 9) return 'LinkedIn posts carry up to nine images.';
  if (images.length > 10) return `${name} posts carry up to ten images.`;
  if (forPublish && platform === 'INSTAGRAM' && !videos.length && !images.length) return 'Instagram posts need an image or a video.';
  return null;
}

async function event(contentId: string, customerId: string, action: string, actorId?: string | null, comment?: string) {
  const d = await db();
  await d.contentEvent.create({ data: { contentId, customerId, action, actorId: actorId ?? null, comment } });
}

export async function contentJson(c: any) {
  const d = await db();
  const assets = c.mediaAssetIds.length ? await d.asset.findMany({ where: { id: { in: c.mediaAssetIds } }, select: { id: true, mime: true, kind: true, meta: true } }) : [];
  const form = c.formId ? await d.enquiryForm.findUnique({ where: { id: c.formId }, select: { id: true, name: true, slug: true } }) : null;
  return {
    ...c,
    media: (c.mediaAssetIds as string[]).map((id) => { const x = assets.find((y) => y.id === id); return { id, url: assetUrl(id), mime: x?.mime ?? 'image/png', kind: x?.mime?.startsWith('video/') ? 'video' : (x?.meta as any)?.poster ? 'poster' : 'image' }; }),
    thumbUrl: c.mediaAssetIds[0] ? assetUrl(c.mediaAssetIds[0]) : null,
    form: form ? { ...form, url: `${env.appBaseUrl}/f/${form.slug}` } : null,
    approvalCurrent: !!c.approvedHash && c.approvedHash === approvalHash(c),
  };
}

/* ---------- AI concepts ---------- */
router.post('/generate', staffOnly, route(async (req, res) => {
  const a = actorOf(req);
  const body = parse(z.object({
    customerId: z.string(),
    type: z.enum(CONTENT_TYPES),
    objective: z.string().trim().min(3).max(600),
    cta: z.string().trim().max(160).optional(),
    formId: z.string().optional(),
    count: z.number().int().min(1).max(3).default(3),
  }), req.body);
  await customerAccess(a, body.customerId);
  const d = await db();
  const c = await d.customer.findUniqueOrThrow({ where: { id: body.customerId } });
  if (!(c.services as any)?.content) throw error.conflict('Content creation is not activated for this customer.');
  if (body.formId && !(await d.enquiryForm.findFirst({ where: { id: body.formId, customerId: body.customerId } }))) throw error.badRequest('Form not found');
  const gen = await d.aiGeneration.create({ data: { customerId: body.customerId, kind: 'CONCEPTS', input: body, createdById: a.id } });
  await enqueue({ type: 'content.concepts', customerId: body.customerId, payload: { generationId: gen.id }, dedupeKey: `concepts:${gen.id}`, maxAttempts: 2 });
  res.status(202).json({ generation: gen });
}));

router.get('/generations/:id', staffOnly, route(async (req, res) => {
  const a = actorOf(req);
  const d = await db();
  const gen = await owned(a, await d.aiGeneration.findUnique({ where: { id: req.params.id } }));
  res.json({ generation: gen });
}));

/** Turn a chosen concept into an editable draft. */
router.post('/from-concept', staffOnly, route(async (req, res) => {
  const a = actorOf(req);
  const { generationId, index, title } = parse(z.object({ generationId: z.string(), index: z.number().int().min(0).max(2), title: z.string().max(160).optional() }), req.body);
  const d = await db();
  const gen = await owned(a, await d.aiGeneration.findUnique({ where: { id: generationId } }));
  const concept = (gen.output as any)?.concepts?.[index];
  if (gen.status !== 'SUCCEEDED' || !concept) throw error.badRequest('That concept is not available');
  const input = gen.input as any;
  const form = input.formId ? await d.enquiryForm.findUnique({ where: { id: input.formId } }) : null;
  const item = await d.contentItem.create({
    data: {
      customerId: gen.customerId, type: input.type, objective: input.objective, title: title || concept.headline || 'Untitled post',
      headline: concept.headline, caption: concept.caption, hashtags: concept.hashtags ?? [], cta: concept.cta, formId: input.formId ?? null,
      ctaUrl: form ? `${env.appBaseUrl}/f/${form.slug}` : null, generationId: gen.id, conceptIndex: index, createdById: a.id,
    },
  });
  await event(item.id, item.customerId, 'CREATED', a.id, `From AI concept ${index + 1}`);
  res.status(201).json({ content: await contentJson(item) });
}));

/* ---------- CRUD ---------- */
router.get('/', route(async (req, res) => {
  const a = actorOf(req);
  const where: any = await scopeWhere(a, (req.query.customerId as string) || (a.role === 'CUSTOMER' ? a.customerId : null));
  if (req.query.status) where.status = { in: String(req.query.status).split(',') as ContentStatus[] };
  if (req.query.from || req.query.to) where.OR = [
    { scheduledAt: { gte: req.query.from ? new Date(String(req.query.from)) : undefined, lt: req.query.to ? new Date(String(req.query.to)) : undefined } },
    { publishedAt: { gte: req.query.from ? new Date(String(req.query.from)) : undefined, lt: req.query.to ? new Date(String(req.query.to)) : undefined } },
  ];
  if (a.role === 'CUSTOMER') where.status = where.status ?? { not: 'DRAFT' };
  else if (!req.query.status) where.status = { not: 'ARCHIVED' };
  const d = await db();
  const items = await d.contentItem.findMany({ where, orderBy: [{ updatedAt: 'desc' }], take: Math.min(Number(req.query.limit) || 200, 500) });
  const customers = await d.customer.findMany({ where: { id: { in: [...new Set(items.map((i) => i.customerId))] } }, select: { id: true, name: true } });
  const names = Object.fromEntries(customers.map((c) => [c.id, c.name]));
  res.json({ items: await Promise.all(items.map(async (i) => ({ ...(await contentJson(i)), customerName: names[i.customerId] }))) });
}));

router.get('/:id', route(async (req, res) => {
  const a = actorOf(req);
  const d = await db();
  const item = await owned(a, await d.contentItem.findUnique({ where: { id: req.params.id } }));
  if (a.role === 'CUSTOMER' && item.status === 'DRAFT') throw error.notFound('Not found');
  const [events, attempts, design, gen] = await Promise.all([
    d.contentEvent.findMany({ where: { contentId: item.id }, orderBy: { createdAt: 'desc' }, take: 50 }),
    d.publishAttempt.findMany({ where: { contentId: item.id }, orderBy: { startedAt: 'desc' } }),
    item.designId ? d.design.findUnique({ where: { id: item.designId }, select: { id: true, name: true, width: true, height: true, exportAssetId: true } }) : null,
    item.generationId && a.role !== 'CUSTOMER' ? d.aiGeneration.findUnique({ where: { id: item.generationId }, select: { id: true, output: true } }) : null,
  ]);
  const actorIds = [...new Set(events.map((e) => e.actorId).filter(Boolean))] as string[];
  const users = await d.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, name: true, role: true } });
  res.json({
    content: await contentJson(item),
    events: events.map((e) => ({ ...e, actor: users.find((u) => u.id === e.actorId) ?? null })),
    attempts,
    design,
    concept: gen ? (gen.output as any)?.concepts?.[item.conceptIndex ?? 0] ?? null : null,
  });
}));

router.post('/', staffOnly, route(async (req, res) => {
  const a = actorOf(req);
  const body = parse(z.object({ customerId: z.string(), type: z.enum(CONTENT_TYPES), title: z.string().trim().min(1).max(160), caption: z.string().max(3000).default('') }), req.body);
  await customerAccess(a, body.customerId);
  const d = await db();
  const item = await d.contentItem.create({ data: { ...body, createdById: a.id } });
  await event(item.id, item.customerId, 'CREATED', a.id);
  res.status(201).json({ content: await contentJson(item) });
}));

const editSchema = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  headline: z.string().max(200).nullable().optional(),
  caption: z.string().max(3000).optional(),
  description: z.string().max(2000).nullable().optional(),
  hashtags: z.array(z.string().trim().regex(/^[\p{L}\p{N}_]+$/u, 'Hashtags may use letters, numbers and underscores only').max(60)).max(12).optional(),
  cta: z.string().max(160).nullable().optional(),
  formId: z.string().nullable().optional(),
  mediaAssetIds: z.array(z.string()).max(10).optional(),
  platform: z.enum(PLATFORMS).optional(),
  designId: z.string().nullable().optional(),
  videoId: z.string().nullable().optional(),
});

router.patch('/:id', staffOnly, route(async (req, res) => {
  const a = actorOf(req);
  const body = parse(editSchema, req.body);
  const d = await db();
  const item = await owned(a, await d.contentItem.findUnique({ where: { id: req.params.id } }));
  if (['PUBLISHING', 'PUBLISHED', 'UNCERTAIN'].includes(item.status)) throw error.conflict('Published or publishing content cannot be edited.');
  const data: any = { ...body };
  if (body.formId !== undefined) {
    if (body.formId) {
      const f = await d.enquiryForm.findFirst({ where: { id: body.formId, customerId: item.customerId } });
      if (!f) throw error.badRequest('Form not found in this workspace');
      data.ctaUrl = `${env.appBaseUrl}/f/${f.slug}`;
    } else data.ctaUrl = null;
  }
  if (body.mediaAssetIds || body.platform) {
    const ids = body.mediaAssetIds ?? item.mediaAssetIds;
    const found = await d.asset.findMany({ where: { id: { in: ids }, customerId: item.customerId, deletedAt: null }, select: { id: true, mime: true, meta: true } });
    if (body.mediaAssetIds && found.length !== new Set(body.mediaAssetIds).size) throw error.badRequest('Media not found in this workspace');
    const problem = mediaProblem(body.platform ?? item.platform, found);
    if (problem) throw error.badRequest(problem);
  }
  if (body.platform && body.platform !== item.platform) data.authorUrn = null;
  const next = { ...item, ...data };
  const changedApproved = item.approvedHash && approvalHash(next) !== item.approvedHash;
  if (changedApproved && ['APPROVED', 'SCHEDULED', 'IN_REVIEW'].includes(item.status)) {
    data.status = 'DRAFT'; data.approvedAt = null; data.approvedById = null; data.approvedHash = null; data.scheduledAt = null;
  }
  const updated = await d.contentItem.update({ where: { id: item.id }, data });
  await event(item.id, item.customerId, changedApproved ? 'EDITED_APPROVAL_RESET' : 'EDITED', a.id, changedApproved ? 'Edited after approval; approval was withdrawn' : undefined);
  res.json({ content: await contentJson(updated) });
}));

/* ---------- Approval ---------- */
router.post('/:id/submit', staffOnly, route(async (req, res) => {
  const a = actorOf(req);
  const { comment } = parse(z.object({ comment: z.string().max(1000).optional() }), req.body);
  const d = await db();
  const item = await owned(a, await d.contentItem.findUnique({ where: { id: req.params.id } }));
  if (!['DRAFT', 'CHANGES_REQUESTED'].includes(item.status)) throw error.conflict('Only drafts can be sent for approval.');
  if (!item.caption.trim()) throw error.badRequest('Write a caption before sending for approval.');
  const r = await d.contentItem.updateMany({ where: { id: item.id, status: item.status }, data: { status: 'IN_REVIEW' } });
  if (!r.count) throw error.conflict('This post changed; reload and try again.');
  await event(item.id, item.customerId, 'SUBMITTED', a.id, comment);
  await audit(req, 'content.submitted', { customerId: item.customerId, entityType: 'content', entityId: item.id, meta: { title: item.title } });
  const { customerUsers } = await customerAudience(item.customerId);
  await notifyUsers(customerUsers, { customerId: item.customerId, kind: 'APPROVAL_REQUESTED', title: 'A post is ready for your approval', body: item.title, link: `/portal/content?item=${item.id}`, email: true });
  res.json({ ok: true });
}));

async function decide(a: Actor, req: express.Request, id: string, approve: boolean, comment?: string) {
  const d = await db();
  const item = await owned(a, await d.contentItem.findUnique({ where: { id } }));
  if (item.status !== 'IN_REVIEW') throw error.conflict('This post is not waiting for approval.');
  if (a.role !== 'CUSTOMER') {
    if (a.role !== 'SUPER_ADMIN') throw error.forbidden('Approval comes from the customer.');
    if (!comment || comment.length < 5) throw error.badRequest('When approving on the customer\'s behalf, record how they approved (e.g. "Approved by email on 3 Jan").');
  }
  const data = approve
    ? { status: 'APPROVED' as const, approvedAt: new Date(), approvedById: a.id, approvedHash: approvalHash(item) }
    : { status: 'CHANGES_REQUESTED' as const };
  const r = await d.contentItem.updateMany({ where: { id: item.id, status: 'IN_REVIEW' }, data });
  if (!r.count) throw error.conflict('This post changed; reload and try again.');
  await event(item.id, item.customerId, approve ? 'APPROVED' : 'CHANGES_REQUESTED', a.id, comment);
  await audit(req, approve ? 'content.approved' : 'content.changes_requested', { customerId: item.customerId, entityType: 'content', entityId: item.id, meta: { title: item.title, onBehalf: a.role !== 'CUSTOMER' } });
  const { employees } = await customerAudience(item.customerId);
  await notifyUsers([...employees, item.createdById ?? ''], { customerId: item.customerId, kind: approve ? 'CONTENT_APPROVED' : 'CHANGES_REQUESTED', title: approve ? `Approved: ${item.title}` : `Changes requested: ${item.title}`, body: comment, link: `/marketing?customer=${item.customerId}&item=${item.id}` });
}

/** A customer approves several posts at once. Each is approved on its own, and only the version they were shown. */
router.post('/approve-selected', route(async (req, res) => {
  const a = actorOf(req);
  if (a.role !== 'CUSTOMER') throw error.forbidden('Approval comes from the customer.');
  const { items } = parse(z.object({ items: z.array(z.object({ id: z.string(), updatedAt: z.string().datetime() })).min(1).max(100) }), req.body);
  const d = await db();
  const approved: string[] = [];
  const failed: Array<{ id: string; reason: string }> = [];
  for (const it of new Map(items.map((x) => [x.id, x])).values()) {
    try {
      const item = await owned(a, await d.contentItem.findUnique({ where: { id: it.id } }));
      if (item.updatedAt.getTime() !== new Date(it.updatedAt).getTime()) throw error.conflict('This post changed; review it again.');
      await decide(a, req, it.id, true);
      approved.push(it.id);
    } catch (e: any) {
      if (!e?.statusCode || e.statusCode >= 500) throw e;
      failed.push({ id: it.id, reason: e.message });
    }
  }
  res.json({ approved, failed });
}));

router.post('/:id/approve', route(async (req, res) => {
  const { comment } = parse(z.object({ comment: z.string().max(1000).optional() }), req.body);
  await decide(actorOf(req), req, req.params.id, true, comment);
  res.json({ ok: true });
}));

router.post('/:id/request-changes', route(async (req, res) => {
  const { comment } = parse(z.object({ comment: z.string().trim().min(3, 'Tell the team what to change').max(1000) }), req.body);
  await decide(actorOf(req), req, req.params.id, false, comment);
  res.json({ ok: true });
}));

/* ---------- Scheduling ---------- */
router.post('/:id/schedule', staffOnly, route(async (req, res) => {
  const a = actorOf(req);
  const { scheduledAt, authorUrn } = parse(z.object({ scheduledAt: z.string().datetime({ offset: true }).or(z.literal('now')), authorUrn: z.string().optional() }), req.body);
  const d = await db();
  const item = await owned(a, await d.contentItem.findUnique({ where: { id: req.params.id } }));
  if (!['APPROVED', 'SCHEDULED', 'FAILED'].includes(item.status)) throw error.conflict('Only approved posts can be scheduled.');
  if (!item.approvedHash || item.approvedHash !== approvalHash(item)) throw error.conflict('The approved version has changed. Send it for approval again.');
  const customer = await d.customer.findUniqueOrThrow({ where: { id: item.customerId } });
  const platform = (item.platform || 'LINKEDIN') as PublishPlatform;
  const pname = PLATFORM_NAME[platform];
  if (!(customer.services as any)?.publishing) throw error.conflict('Publishing is not activated for this customer.');
  const conn = await d.connection.findUnique({ where: { customerId_kind: { customerId: item.customerId, kind: platform } } });
  if (!conn || conn.status !== 'CONNECTED') throw error.conflict(`Connect the customer's ${platform === 'FACEBOOK' ? 'Facebook Page' : pname + ' account'} before scheduling.`);
  const cm = (conn.meta ?? {}) as any;
  const targets: string[] = platform === 'LINKEDIN' ? (cm.authors ?? []).map((x: any) => x.urn) : platform === 'FACEBOOK' ? (cm.pages ?? []).map((x: any) => x.id) : (cm.accounts ?? []).map((x: any) => x.id);
  const author = authorUrn ?? item.authorUrn ?? (platform === 'LINKEDIN' ? cm.defaultAuthor : platform === 'FACEBOOK' ? cm.defaultPage : cm.defaultAccount);
  if (!targets.includes(author)) throw error.badRequest(platform === 'LINKEDIN' ? 'Choose who the post is published as.' : platform === 'FACEBOOK' ? 'Choose the Facebook Page to post to.' : 'Choose the Instagram account to post to.');
  if (platform !== 'LINKEDIN') {
    const media = item.mediaAssetIds.length ? await d.asset.findMany({ where: { id: { in: item.mediaAssetIds }, deletedAt: null }, select: { mime: true, meta: true } }) : [];
    const problem = mediaProblem(platform, media, true);
    if (problem) throw error.conflict(problem);
    if (platform === 'INSTAGRAM' && env.providerMode !== 'mock' && !isPubliclyReachable()) throw error.conflict('Instagram fetches the image from VoilaMark, so the app must be on a public web address (it is on localhost now). Facebook and LinkedIn work from localhost.');
  }
  const when = scheduledAt === 'now' ? new Date() : new Date(scheduledAt);
  if (scheduledAt !== 'now' && when.getTime() < Date.now() - 60_000) throw error.badRequest('Choose a time in the future.');
  if (conn.expiresAt && conn.expiresAt < when) throw error.conflict(`The LinkedIn connection expires on ${conn.expiresAt.toDateString()}, before this date. Reconnect it first.`);
  const monthStart = new Date(Date.UTC(when.getUTCFullYear(), when.getUTCMonth(), 1));
  const monthEnd = new Date(Date.UTC(when.getUTCFullYear(), when.getUTCMonth() + 1, 1));
  const inMonth = await d.contentItem.count({ where: { customerId: item.customerId, id: { not: item.id }, OR: [{ status: { in: ['SCHEDULED', 'PUBLISHING'] }, scheduledAt: { gte: monthStart, lt: monthEnd } }, { status: 'PUBLISHED', publishedAt: { gte: monthStart, lt: monthEnd } }] } });
  if (inMonth >= customer.monthlyPostLimit) throw error.conflict(`${customer.name} has reached its limit of ${customer.monthlyPostLimit} posts for that month.`);
  const r = await d.contentItem.updateMany({ where: { id: item.id, status: item.status }, data: { status: 'SCHEDULED', scheduledAt: when, authorUrn: author, lastError: null } });
  if (!r.count) throw error.conflict('This post changed; reload and try again.');
  await event(item.id, item.customerId, 'SCHEDULED', a.id, when.toISOString());
  await audit(req, 'content.scheduled', { customerId: item.customerId, entityType: 'content', entityId: item.id, meta: { title: item.title, at: when } });
  if (when.getTime() <= Date.now() + 15_000) await enqueue({ type: 'content.publish', customerId: item.customerId, payload: { contentId: item.id }, dedupeKey: publishJobKey(item.id, when) });
  res.json({ ok: true, scheduledAt: when });
}));

router.post('/:id/unschedule', staffOnly, route(async (req, res) => {
  const a = actorOf(req);
  const d = await db();
  const item = await owned(a, await d.contentItem.findUnique({ where: { id: req.params.id } }));
  const r = await d.contentItem.updateMany({ where: { id: item.id, status: 'SCHEDULED' }, data: { status: 'APPROVED', scheduledAt: null } });
  if (!r.count) throw error.conflict('Only scheduled posts that have not started publishing can be unscheduled.');
  if (item.scheduledAt) await d.job.updateMany({ where: { dedupeKey: publishJobKey(item.id, item.scheduledAt), status: 'QUEUED' }, data: { status: 'CANCELLED', finishedAt: new Date() } });
  await event(item.id, item.customerId, 'UNSCHEDULED', a.id);
  res.json({ ok: true });
}));

/** A person confirms what happened to an uncertain publish after checking LinkedIn. */
router.post('/:id/resolve', staffOnly, route(async (req, res) => {
  const a = actorOf(req);
  const body = parse(z.object({ outcome: z.enum(['published', 'not_published']), url: z.string().url().regex(/^https:\/\/(www\.|m\.)?(linkedin|facebook|instagram)\.com\//, 'Paste the link to the post').optional() }), req.body);
  const d = await db();
  const item = await owned(a, await d.contentItem.findUnique({ where: { id: req.params.id } }));
  if (!['UNCERTAIN', 'FAILED'].includes(item.status)) throw error.conflict('Only failed or uncertain posts need resolving.');
  if (body.outcome === 'published') {
    if (!body.url) throw error.badRequest('Paste the link to the published post.');
    await d.contentItem.update({ where: { id: item.id }, data: { status: 'PUBLISHED', publishedAt: item.scheduledAt ?? new Date(), externalUrl: body.url, lastError: null } });
  } else {
    // Confirmed not on LinkedIn: back to Approved so it can be rescheduled. The earlier attempt keys are
    // retired so a new attempt is allowed; nothing is ever retried without this human confirmation.
    await d.contentItem.update({ where: { id: item.id }, data: { status: 'APPROVED', scheduledAt: null, lastError: null } });
    for (const at of await d.publishAttempt.findMany({ where: { contentId: item.id, status: { in: ['UNCERTAIN', 'FAILED'] } } })) {
      await d.publishAttempt.update({ where: { id: at.id }, data: { idempotencyKey: `${at.idempotencyKey}:retired:${at.id}`, status: at.status === 'UNCERTAIN' ? 'NOT_PUBLISHED' : at.status } });
    }
  }
  await event(item.id, item.customerId, body.outcome === 'published' ? 'RESOLVED_PUBLISHED' : 'RESOLVED_NOT_PUBLISHED', a.id, body.url);
  await audit(req, 'content.publish_resolved', { customerId: item.customerId, entityType: 'content', entityId: item.id, meta: body });
  res.json({ ok: true });
}));

router.delete('/:id', staffOnly, route(async (req, res) => {
  const a = actorOf(req);
  const d = await db();
  const item = await owned(a, await d.contentItem.findUnique({ where: { id: req.params.id } }));
  if (['PUBLISHING', 'SCHEDULED'].includes(item.status)) throw error.conflict('Unschedule the post before archiving it.');
  await d.contentItem.update({ where: { id: item.id }, data: { status: 'ARCHIVED' } });
  await event(item.id, item.customerId, 'ARCHIVED', a.id);
  res.json({ ok: true });
}));

export default router;
