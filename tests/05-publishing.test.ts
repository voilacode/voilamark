import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { resetDb, makeUser, makeCustomer, assign, signIn, connectLinkedIn, approvedPost } from './helpers.js';
import { db } from '../src/api/lib/core.js';
import { drain } from '../src/api/jobs/runner.js';
import { scheduleTick } from '../src/api/jobs/scheduler.js';
import { linkedinMock } from '../src/api/lib/providers/linkedin.js';

let emp: Awaited<ReturnType<typeof signIn>>;
let customerId: string;

beforeAll(async () => {
  await resetDb();
  const c = await makeCustomer('Acme Clinics');
  customerId = c.id;
  const e = await makeUser('EMPLOYEE', 'emp@t.test');
  await assign(c.id, e.id);
  emp = await signIn('emp@t.test');
  await connectLinkedIn(customerId);
});
beforeEach(() => linkedinMock.reset());

describe('LinkedIn scheduling and publishing (acceptance tests 2 and 10)', () => {
  it('schedules an approved post and the worker publishes it once, recording the real post id', async () => {
    const p = await approvedPost(customerId, 'Spring check-ups');
    const at = new Date(Date.now() + 2000);
    expect((await emp.post(`/api/content/${p.id}/schedule`).send({ scheduledAt: at.toISOString() })).status).toBe(200);
    await new Promise((r) => setTimeout(r, 2100));
    await scheduleTick(); await drain();
    await scheduleTick(); await drain(); // a second tick must not publish again
    const item = await (await db()).contentItem.findUniqueOrThrow({ where: { id: p.id } });
    expect(item.status).toBe('PUBLISHED');
    expect(item.externalId).toMatch(/^urn:li:share:/);
    expect(item.externalUrl).toContain(item.externalId!);
    expect(linkedinMock.posts).toHaveLength(1);
    expect(linkedinMock.posts[0].commentary).toContain('{hashtag|\\#|health}');
  });

  it('survives a worker crash after the request was sent: marks UNCERTAIN, never posts twice', async () => {
    const p = await approvedPost(customerId, 'Crash test');
    const d = await db();
    await d.contentItem.update({ where: { id: p.id }, data: { status: 'PUBLISHING', scheduledAt: new Date() } });
    await d.publishAttempt.create({ data: { customerId, contentId: p.id, idempotencyKey: `${p.id}:${p.approvedHash}`, status: 'SENDING' } });
    // a crashed job whose lease expired is claimed again
    await d.job.create({ data: { type: 'content.publish', customerId, payload: { contentId: p.id }, status: 'RUNNING', lockedBy: 'dead-worker', lockedUntil: new Date(Date.now() - 1000), attempts: 1 } });
    await drain();
    const item = await d.contentItem.findUniqueOrThrow({ where: { id: p.id } });
    expect(item.status).toBe('UNCERTAIN');
    expect(linkedinMock.posts).toHaveLength(0);
  });

  it('a timeout from LinkedIn is reported as uncertain, not as success or failure', async () => {
    const p = await approvedPost(customerId, 'Timeout');
    linkedinMock.failNext = 'timeout';
    await emp.post(`/api/content/${p.id}/schedule`).send({ scheduledAt: 'now' });
    await drain();
    const item = await (await db()).contentItem.findUniqueOrThrow({ where: { id: p.id } });
    expect(item.status).toBe('UNCERTAIN');
    expect(item.externalId).toBeNull();
    // a person confirms it is not on LinkedIn; it can then be scheduled again and published once
    expect((await emp.post(`/api/content/${p.id}/resolve`).send({ outcome: 'not_published' })).status).toBe(200);
    await emp.post(`/api/content/${p.id}/schedule`).send({ scheduledAt: 'now' });
    await drain();
    expect((await (await db()).contentItem.findUniqueOrThrow({ where: { id: p.id } })).status).toBe('PUBLISHED');
    expect(linkedinMock.posts).toHaveLength(1);
  });

  it('a revoked token fails the post and marks the connection expired', async () => {
    const p = await approvedPost(customerId, 'Revoked');
    linkedinMock.failNext = { status: 401, message: 'Invalid access token' };
    await emp.post(`/api/content/${p.id}/schedule`).send({ scheduledAt: 'now' });
    await drain();
    const d = await db();
    expect((await d.contentItem.findUniqueOrThrow({ where: { id: p.id } })).status).toBe('FAILED');
    expect((await d.connection.findFirstOrThrow({ where: { customerId, kind: 'LINKEDIN' } })).status).toBe('EXPIRED');
    await connectLinkedIn(customerId);
  });

  it('refuses to schedule past the connection expiry and when the post limit is reached', async () => {
    await connectLinkedIn(customerId, { expiresAt: new Date(Date.now() + 86400_000) });
    const p = await approvedPost(customerId, 'Far future');
    const r = await emp.post(`/api/content/${p.id}/schedule`).send({ scheduledAt: new Date(Date.now() + 5 * 86400_000).toISOString() });
    expect(r.status).toBe(409);
    expect(r.body.message).toMatch(/expires/);
    await connectLinkedIn(customerId);
    await (await db()).customer.update({ where: { id: customerId }, data: { monthlyPostLimit: 0 } });
    expect((await emp.post(`/api/content/${p.id}/schedule`).send({ scheduledAt: 'now' })).status).toBe(409);
    await (await db()).customer.update({ where: { id: customerId }, data: { monthlyPostLimit: 50 } });
  });

  it('unscheduling cancels the queued job', async () => {
    const p = await approvedPost(customerId, 'Unschedule me');
    await emp.post(`/api/content/${p.id}/schedule`).send({ scheduledAt: new Date(Date.now() + 30_000).toISOString() });
    await scheduleTick();
    expect((await emp.post(`/api/content/${p.id}/unschedule`)).status).toBe(200);
    await drain();
    expect((await (await db()).contentItem.findUniqueOrThrow({ where: { id: p.id } })).status).toBe('APPROVED');
    expect(linkedinMock.posts).toHaveLength(0);
  });
});
