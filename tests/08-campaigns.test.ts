import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import request from 'supertest';
import { resetDb, makeUser, makeCustomer, assign, signIn, connectMailboxes, verifiedProspect, getApp } from './helpers.js';
import { db } from '../src/api/lib/core.js';
import { drain } from '../src/api/jobs/runner.js';
import { queueDueEmails, inSendingWindow } from '../src/api/jobs/campaign.job.js';
import { mailMock } from '../src/api/lib/providers/mail.js';

let emp: Awaited<ReturnType<typeof signIn>>;
let customerId: string;
let p1: any, p2: any, p3: any;

beforeAll(async () => {
  await resetDb();
  const c = await makeCustomer('Acme Software');
  customerId = c.id;
  const e = await makeUser('EMPLOYEE', 'emp@t.test');
  await assign(c.id, e.id);
  emp = await signIn('emp@t.test');
  await connectMailboxes(customerId);
  p1 = await verifiedProspect(customerId, 'meera@lotus.test');
  p2 = await verifiedProspect(customerId, 'arun@neem.test', { personName: 'Arun Das', companyName: 'Neem Hospitals' });
  p3 = await verifiedProspect(customerId, 'guess@nowhere.test', { emailStatus: 'RISKY' });
});
beforeEach(() => mailMock.reset());

const sendAll = async () => { for (let i = 0; i < 3; i++) { await queueDueEmails(); await drain(undefined, 100); } };

describe('Acceptance test 6: verified prospects → template campaign → review → approved scheduled execution', () => {
  let id: string;
  it('builds a campaign in five steps and only accepts checked addresses', async () => {
    const c = await emp.post('/api/campaigns').send({ customerId, name: 'Clinic software outreach' });
    id = c.body.campaign.id;
    const r = await emp.put(`/api/campaigns/${id}/recipients`).send({ prospectIds: [p1.id, p2.id, p3.id] });
    expect(r.body.added).toBe(2);
    expect(r.body.skipped).toEqual([{ id: p3.id, reason: 'No checked business email' }]);
    const t = await emp.get(`/api/templates?customerId=${customerId}`);
    const tpl = t.body.templates.find((x: any) => x.name === 'Software: project enquiry');
    const steps = [{ delayDays: 0, subject: tpl.subject, body: tpl.body }, ...tpl.followUps];
    expect((await emp.put(`/api/campaigns/${id}`).send({ templateId: tpl.id, steps, quietStartHour: 0, quietEndHour: 0, sendWeekends: true, dailyLimit: 50 })).status).toBe(200);
    expect((await emp.put(`/api/campaigns/${id}`).send({ steps: [{ delayDays: 0, subject: 'Hi {{nickname}}', body: 'Hello there, long enough body' }] })).status).toBe(400);
    expect((await emp.post(`/api/campaigns/${id}/approve`)).status).toBe(400); // not prepared yet
    expect((await emp.post(`/api/campaigns/${id}/prepare`)).status).toBe(200);
    const view = await emp.get(`/api/campaigns/${id}`);
    const draft = view.body.recipients.find((x: any) => x.email === 'meera@lotus.test').drafts[0];
    expect(draft.body).toContain('Hi Meera');
    expect(draft.subject).toBe('Help with clinic management software');
    expect(draft.body).not.toContain('{{');
  });

  it('approval freezes the content and sending starts; each address gets exactly one first email', async () => {
    expect((await emp.post(`/api/campaigns/${id}/approve`)).status).toBe(200);
    expect((await emp.put(`/api/campaigns/${id}`).send({ name: 'changed' })).status).toBe(409);
    await sendAll();
    expect(mailMock.sent).toHaveLength(2);
    expect(new Set(mailMock.sent.map((m) => m.to)).size).toBe(2);
    const m = mailMock.sent[0];
    expect(m.headers?.['List-Unsubscribe']).toMatch(/\/api\/public\/unsubscribe\//);
    expect(m.headers?.['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
    expect(m.text).toContain('unsubscribe here');
    const d = await db();
    expect(await d.emailMessage.count({ where: { campaignId: id, status: 'SENT' } })).toBe(2);
    expect((await d.prospect.findUniqueOrThrow({ where: { id: p1.id } })).status).toBe('IN_CAMPAIGN');
  });

  it('never sends the same step twice, even when the job is delivered again', async () => {
    const d = await db();
    await d.job.updateMany({ where: { type: 'campaign.send' }, data: { status: 'QUEUED', runAt: new Date() } });
    await drain(undefined, 100);
    expect(mailMock.sent).toHaveLength(0);
  });

  it('a worker crash mid-send results in UNCERTAIN, not a duplicate email', async () => {
    const d = await db();
    const r = await d.campaignRecipient.findFirstOrThrow({ where: { campaignId: id, email: 'arun@neem.test' } });
    await d.campaignRecipient.update({ where: { id: r.id }, data: { nextSendAt: new Date() } });
    await d.emailMessage.create({ data: { customerId, threadId: r.threadId!, direction: 'OUT', campaignId: id, recipientId: r.id, step: 1, fromAddr: 'sales@acme.test', toAddr: r.email, subject: 'x', bodyText: 'x', status: 'SENDING', idempotencyKey: `${r.id}:1` } });
    await sendAll();
    expect(mailMock.sent.filter((m) => m.to === 'arun@neem.test')).toHaveLength(0);
    expect((await d.emailMessage.findUniqueOrThrow({ where: { idempotencyKey: `${r.id}:1` } })).status).toBe('UNCERTAIN');
  });

  it('one-click unsubscribe stops the sequence and suppresses the address', async () => {
    const d = await db();
    const msg = await d.emailMessage.findFirstOrThrow({ where: { toAddr: 'meera@lotus.test', step: 0 } });
    const token = msg.bodyText.match(/unsubscribe\/([A-Za-z0-9_.-]+)/)![1];
    const r = await request(await getApp()).post(`/api/public/unsubscribe/${token}`).type('form').send('List-Unsubscribe=One-Click');
    expect(r.status).toBe(200);
    const rec = await d.campaignRecipient.findFirstOrThrow({ where: { campaignId: id, email: 'meera@lotus.test' } });
    expect(rec.status).toBe('UNSUBSCRIBED');
    await d.campaignRecipient.update({ where: { id: rec.id }, data: { status: 'ACTIVE', nextSendAt: new Date() } }); // even if reactivated by mistake…
    await sendAll();
    expect(mailMock.sent.filter((m) => m.to === 'meera@lotus.test')).toHaveLength(0); // …the suppression list blocks it
    const tampered = await request(await getApp()).post(`/api/public/unsubscribe/${token.slice(0, -2)}xx`).send({});
    expect(tampered.status).toBe(400);
  });

  it('an SMTP rejection is recorded as a bounce and the address is suppressed', async () => {
    const d = await db();
    const p4 = await verifiedProspect(customerId, 'old@gone.test');
    const c = await emp.post('/api/campaigns').send({ customerId, name: 'Bounce test' });
    await emp.put(`/api/campaigns/${c.body.campaign.id}/recipients`).send({ prospectIds: [p4.id] });
    await emp.put(`/api/campaigns/${c.body.campaign.id}`).send({ steps: [{ delayDays: 0, subject: 'Hello', body: 'Hello {{firstName|there}}, a short note.' }], quietStartHour: 0, quietEndHour: 0, sendWeekends: true });
    await emp.post(`/api/campaigns/${c.body.campaign.id}/prepare`);
    await emp.post(`/api/campaigns/${c.body.campaign.id}/approve`);
    mailMock.failSmtp = 'reject';
    await sendAll();
    expect((await d.suppression.findFirst({ where: { customerId, email: 'old@gone.test' } }))?.reason).toBe('BOUNCE');
    expect((await d.emailMessage.findFirstOrThrow({ where: { toAddr: 'old@gone.test' } })).status).toBe('BOUNCED');
  });

  it('respects quiet hours and weekends', () => {
    const c = { timezone: 'Asia/Kolkata', quietStartHour: 19, quietEndHour: 9, sendWeekends: false };
    expect(inSendingWindow(c, new Date('2026-12-23T06:00:00Z'))).toBe(true); // Wed 11:30 IST
    expect(inSendingWindow(c, new Date('2026-12-23T16:00:00Z'))).toBe(false); // Wed 21:30 IST
    expect(inSendingWindow(c, new Date('2026-12-26T06:00:00Z'))).toBe(false); // Saturday
  });

  it('pausing stops sending and stopping cancels the rest', async () => {
    expect((await emp.post(`/api/campaigns/${id}/pause`)).status).toBe(200);
    expect((await emp.post(`/api/campaigns/${id}/stop`)).status).toBe(200);
    const d = await db();
    expect(await d.campaignRecipient.count({ where: { campaignId: id, status: 'ACTIVE' } })).toBe(0);
  });
});
