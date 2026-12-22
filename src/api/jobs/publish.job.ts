/**
 * LinkedIn publishing (runs in the worker; the browser can be closed).
 *
 * Exactly-once guard rails:
 *  1. The item is claimed atomically: SCHEDULED → PUBLISHING (only one worker wins).
 *  2. One PublishAttempt per approved version (unique idempotency key = contentId + approval hash).
 *  3. The attempt is set to SENDING immediately before the create-post request. If a worker dies
 *     after that point, the redelivered job finds SENDING and marks the post UNCERTAIN instead of
 *     publishing again. A person then confirms what happened on LinkedIn.
 *  4. Media uploads happen before SENDING; failures there are safe to retry.
 * Success is recorded only when LinkedIn returns 201 with the post id. Nothing is ever simulated.
 */
import type { Job, ContentItem } from '@prisma/client';
import { Prisma } from '@prisma/client';
import { db, audit, decryptSecret, encryptSecret } from '../lib/core.js';
import { readAsset } from '../lib/assets.js';
import * as li from '../lib/providers/linkedin.js';
import { notifyUsers, customerAudience } from '../lib/notify.js';
import { approvalHash } from '../features/content/content.route.js';

const aad = (customerId: string) => `${customerId}:LINKEDIN`;

async function event(c: ContentItem, action: string, comment?: string) {
  const d = await db();
  await d.contentEvent.create({ data: { contentId: c.id, customerId: c.customerId, action, comment } });
}

async function finish(c: ContentItem, status: 'PUBLISHED' | 'FAILED' | 'UNCERTAIN', data: Partial<ContentItem>, message?: string) {
  const d = await db();
  await d.contentItem.update({ where: { id: c.id }, data: { status, ...data } as any });
  await event(c, status, message);
  await audit(null, status === 'PUBLISHED' ? 'content.published' : status === 'FAILED' ? 'content.publish_failed' : 'content.publish_uncertain', { customerId: c.customerId, entityType: 'content', entityId: c.id, meta: { title: c.title, url: data.externalUrl, error: message } });
  const { employees, customerUsers } = await customerAudience(c.customerId);
  if (status === 'PUBLISHED') {
    await notifyUsers([...employees, ...customerUsers], { customerId: c.customerId, kind: 'PUBLISHED', title: `Published on LinkedIn: ${c.title}`, link: `/marketing/post/${c.id}?customer=${c.customerId}` });
  } else {
    await notifyUsers(employees, { customerId: c.customerId, kind: 'PUBLISH_PROBLEM', title: status === 'FAILED' ? `Publishing failed: ${c.title}` : `Check LinkedIn: ${c.title}`, body: message, link: `/marketing/post/${c.id}?customer=${c.customerId}`, email: true });
  }
}

export async function publishContent(job: Job) {
  const { contentId } = job.payload as { contentId: string };
  const d = await db();
  let item = await d.contentItem.findUnique({ where: { id: contentId } });
  if (!item || !['SCHEDULED', 'PUBLISHING'].includes(item.status)) return; // unscheduled, edited or already done
  if (item.status === 'SCHEDULED' && item.scheduledAt && item.scheduledAt.getTime() > Date.now() + 60_000) return; // rescheduled later; the scheduler will enqueue again
  const hash = approvalHash(item);
  if (!item.approvedHash || item.approvedHash !== hash) {
    await d.contentItem.update({ where: { id: item.id }, data: { status: 'DRAFT', scheduledAt: null, approvedHash: null, lastError: 'Content changed after approval; it was not published.' } });
    await event(item, 'FAILED', 'Content changed after approval');
    return;
  }

  if (item.status === 'SCHEDULED') {
    const claimed = await d.contentItem.updateMany({ where: { id: item.id, status: 'SCHEDULED', approvedHash: hash }, data: { status: 'PUBLISHING' } });
    if (!claimed.count) return;
    item = (await d.contentItem.findUnique({ where: { id: item.id } }))!;
  }

  const key = `${item.id}:${hash}`;
  let attempt = await d.publishAttempt.findUnique({ where: { idempotencyKey: key } });
  if (attempt?.status === 'SUCCEEDED') {
    await d.contentItem.update({ where: { id: item.id }, data: { status: 'PUBLISHED', externalId: attempt.externalId, externalUrl: attempt.externalUrl, publishedAt: attempt.finishedAt ?? new Date() } });
    return;
  }
  if (attempt && (attempt.status === 'SENDING' || attempt.status === 'UNCERTAIN')) {
    await d.publishAttempt.update({ where: { id: attempt.id }, data: { status: 'UNCERTAIN', finishedAt: new Date(), error: attempt.error ?? 'Worker stopped while waiting for LinkedIn' } });
    await finish(item, 'UNCERTAIN', { lastError: 'VoilaMark did not receive LinkedIn’s answer. Check the profile before trying again.' }, 'No confirmation from LinkedIn');
    return;
  }
  if (attempt?.status === 'FAILED') return; // permanent failure already recorded
  if (!attempt) {
    try {
      attempt = await d.publishAttempt.create({ data: { customerId: item.customerId, contentId: item.id, idempotencyKey: key, status: 'PREPARING' } });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return; // another worker owns this attempt
      throw e;
    }
  }

  // Credentials
  const conn = await d.connection.findUnique({ where: { customerId_kind: { customerId: item.customerId, kind: 'LINKEDIN' } } });
  const fail = async (msg: string, httpStatus?: number) => {
    await d.publishAttempt.update({ where: { id: attempt!.id }, data: { status: 'FAILED', error: msg, httpStatus, finishedAt: new Date() } });
    await finish(item!, 'FAILED', { lastError: msg }, msg);
  };
  if (!conn || conn.status !== 'CONNECTED' || !conn.secretEnc) return fail('LinkedIn is not connected for this customer.');
  let secret = decryptSecret<{ accessToken: string; refreshToken?: string }>(conn.secretEnc, aad(item.customerId));
  if (conn.expiresAt && conn.expiresAt.getTime() < Date.now() + 60_000) {
    if (!secret.refreshToken) {
      await d.connection.update({ where: { id: conn.id }, data: { status: 'EXPIRED', lastError: 'Access expired. Reconnect LinkedIn.' } });
      return fail('The LinkedIn connection has expired. Reconnect it, then reschedule the post.');
    }
    try {
      const t = await li.refreshToken(secret.refreshToken);
      secret = { accessToken: t.accessToken, refreshToken: t.refreshToken };
      await d.connection.update({ where: { id: conn.id }, data: { secretEnc: encryptSecret(secret, aad(item.customerId)), expiresAt: t.expiresAt } });
    } catch {
      await d.connection.update({ where: { id: conn.id }, data: { status: 'EXPIRED', lastError: 'Refresh failed. Reconnect LinkedIn.' } });
      return fail('The LinkedIn connection has expired. Reconnect it, then reschedule the post.');
    }
  }
  const author = item.authorUrn ?? (conn.meta as any)?.defaultAuthor;
  if (!author) return fail('No LinkedIn author is selected.');

  try {
    // Media (safe to retry: nothing is visible on LinkedIn until the post is created)
    let media: { id: string; altText?: string } | null = null;
    let multiImage: string[] | undefined;
    const assets = item.mediaAssetIds.length ? await d.asset.findMany({ where: { id: { in: item.mediaAssetIds }, customerId: item.customerId } }) : [];
    const ordered = item.mediaAssetIds.map((id) => assets.find((a) => a.id === id)).filter(Boolean) as typeof assets;
    const video = ordered.find((a) => a.mime.startsWith('video/'));
    if (video) media = { id: await li.uploadVideo(secret.accessToken, author, await readAsset(video.storageKey)) };
    else if (ordered.length === 1) media = { id: await li.uploadImage(secret.accessToken, author, await readAsset(ordered[0].storageKey)), altText: item.headline ?? item.title };
    else if (ordered.length > 1) multiImage = await Promise.all(ordered.slice(0, 9).map(async (a) => li.uploadImage(secret.accessToken, author, await readAsset(a.storageKey))));

    // Point of no return: mark SENDING first so a crash can never lead to a second post.
    await d.publishAttempt.update({ where: { id: attempt.id }, data: { status: 'SENDING', startedAt: new Date() } });
    const out = await li.createPost(secret.accessToken, { author, commentary: li.toCommentary(item.caption, item.hashtags), media, multiImage });
    await d.publishAttempt.update({ where: { id: attempt.id }, data: { status: 'SUCCEEDED', externalId: out.id, externalUrl: out.url, httpStatus: 201, finishedAt: new Date() } });
    await finish(item, 'PUBLISHED', { publishedAt: new Date(), externalId: out.id, externalUrl: out.url, lastError: null });
  } catch (e: any) {
    const err = e instanceof li.LinkedInError ? e : new li.LinkedInError(String(e?.message || e), 0, true);
    const current = await d.publishAttempt.findUnique({ where: { id: attempt.id } });
    if (err.uncertain || current?.status === 'SENDING' && !(e instanceof li.LinkedInError)) {
      await d.publishAttempt.update({ where: { id: attempt.id }, data: { status: 'UNCERTAIN', error: err.message, httpStatus: err.status || null, finishedAt: new Date() } });
      return finish(item, 'UNCERTAIN', { lastError: 'LinkedIn did not confirm the post. Check the profile before trying again.' }, err.message);
    }
    if (err.status === 401) await d.connection.update({ where: { id: conn.id }, data: { status: 'EXPIRED', lastError: err.message } });
    if (err.retryable && job.attempts < job.maxAttempts) {
      await d.publishAttempt.update({ where: { id: attempt.id }, data: { status: 'PREPARING', error: err.message, httpStatus: err.status || null } });
      throw err; // retried with backoff by the queue
    }
    return fail(err.message, err.status || undefined);
  }
}

/** Engagement figures for published posts, where LinkedIn grants read access (organization posts). */
export async function refreshMetrics(_job: Job) {
  const d = await db();
  const since = new Date(Date.now() - 30 * 86400_000);
  const posts = await d.contentItem.findMany({ where: { status: 'PUBLISHED', publishedAt: { gte: since }, externalId: { not: null } }, take: 100 });
  for (const p of posts) {
    const conn = await d.connection.findUnique({ where: { customerId_kind: { customerId: p.customerId, kind: 'LINKEDIN' } } });
    if (!conn?.secretEnc || conn.status !== 'CONNECTED' || !conn.scopes.includes('r_organization_social') || !p.authorUrn?.includes('organization')) continue;
    try {
      const { accessToken } = decryptSecret<{ accessToken: string }>(conn.secretEnc, aad(p.customerId));
      const m = await li.postMetrics(accessToken, p.externalId!);
      if (m) await d.contentItem.update({ where: { id: p.id }, data: { metrics: m, metricsAt: new Date() } });
    } catch { /* metrics are best-effort */ }
  }
}
