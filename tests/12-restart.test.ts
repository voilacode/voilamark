import { describe, it, expect, beforeAll } from 'vitest';
import { resetDb, makeUser, makeCustomer, assign, signIn, connectLinkedIn, connectMailboxes, verifiedProspect, approvedPost, enableProviders } from './helpers.js';
import { db } from '../src/api/lib/core.js';
import { drain } from '../src/api/jobs/runner.js';
import { scheduleTick } from '../src/api/jobs/scheduler.js';
import { queueDueEmails } from '../src/api/jobs/campaign.job.js';
import { linkedinMock } from '../src/api/lib/providers/linkedin.js';
import { mailMock } from '../src/api/lib/providers/mail.js';

/** Simulates a worker that died mid-run: every RUNNING job's lease is expired so another worker re-claims it. */
async function crashWorker() {
  const d = await db();
  await d.job.updateMany({ where: { status: { in: ['RUNNING', 'SUCCEEDED'] } }, data: { status: 'RUNNING', lockedBy: 'dead-worker', lockedUntil: new Date(Date.now() - 1000) } });
}

let customerId: string; let emp: any;

beforeAll(async () => {
  await resetDb(); linkedinMock.reset(); mailMock.reset();
  await enableProviders();
  const c = await makeCustomer('Acme Software'); customerId = c.id;
  const e = await makeUser('EMPLOYEE', 'emp@t.test'); await assign(c.id, e.id);
  emp = await signIn('emp@t.test');
  await connectLinkedIn(customerId); await connectMailboxes(customerId);
});

describe('Acceptance test 10: scheduled work survives worker restarts without duplicates or double billing', () => {
  it('re-running every job after a crash publishes once, emails once and bills once', async () => {
    const d = await db();
    const post = await approvedPost(customerId, 'Restart post');
    await emp.post(`/api/content/${post.id}/schedule`).send({ scheduledAt: 'now' });
    const p1 = await verifiedProspect(customerId, 'a@one.test');
    const p2 = await verifiedProspect(customerId, 'b@two.test');
    const camp = await emp.post('/api/campaigns').send({ customerId, name: 'Restart campaign' });
    const id = camp.body.campaign.id;
    await emp.put(`/api/campaigns/${id}/recipients`).send({ prospectIds: [p1.id, p2.id] });
    await emp.put(`/api/campaigns/${id}`).send({ steps: [{ delayDays: 0, subject: 'Hello', body: 'Hello {{firstName|there}}, a short note.' }], quietStartHour: 0, quietEndHour: 0, sendWeekends: true });
    await emp.post(`/api/campaigns/${id}/prepare`);
    await emp.post(`/api/campaigns/${id}/approve`);
    const gen = await emp.post('/api/content/generate').send({ customerId, type: 'LINKEDIN_POST', objective: 'Restart billing check', count: 1 });

    await scheduleTick(); await queueDueEmails(); await drain(undefined, 100);
    for (let i = 0; i < 3; i++) { await crashWorker(); await drain(undefined, 100); await scheduleTick(); await queueDueEmails(); await drain(undefined, 100); }

    expect(linkedinMock.posts).toHaveLength(1);
    expect((await d.contentItem.findUniqueOrThrow({ where: { id: post.id } })).status).toBe('PUBLISHED');
    expect(mailMock.sent.map((m) => m.to).sort()).toEqual(['a@one.test', 'b@two.test']);
    expect(await d.emailMessage.count({ where: { campaignId: id, direction: 'OUT' } })).toBe(2);
    const ledger = await d.usageLedger.findMany({ where: { customerId, refId: gen.body.generation.id } });
    expect(ledger).toHaveLength(1);
    expect(ledger[0].calls).toBe(1);
    expect(await d.usageLedger.count({ where: { customerId, kind: 'EMAIL' } })).toBe(2);
  });
});
