import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { resetDb, makeUser, makeCustomer, assign, signIn, connectMailboxes, verifiedProspect, getApp } from './helpers.js';
import { db } from '../src/api/lib/core.js';
import { drain } from '../src/api/jobs/runner.js';
import { queueDueEmails } from '../src/api/jobs/campaign.job.js';
import { mailMock, type InboundMessage } from '../src/api/lib/providers/mail.js';

let emp: Awaited<ReturnType<typeof signIn>>, owner: Awaited<ReturnType<typeof signIn>>, other: Awaited<ReturnType<typeof signIn>>;
let customerId: string;
const inbound = (o: Partial<InboundMessage>): InboundMessage => ({ uid: 1, messageId: `<${Math.random()}@ext.test>`, inReplyTo: null, references: [], from: 'x@ext.test', fromName: null, to: 'sales@acme.test', subject: 'Re: hello', text: '', date: new Date(), isBounce: false, bouncedRecipient: null, autoSubmitted: false, ...o });

beforeAll(async () => {
  await resetDb();
  mailMock.reset();
  const c = await makeCustomer('Acme Software'); customerId = c.id;
  const b = await makeCustomer('Beta Realty');
  const e = await makeUser('EMPLOYEE', 'emp@t.test'); await assign(c.id, e.id);
  await makeUser('CUSTOMER', 'owner@acme.test', c.id);
  await makeUser('CUSTOMER', 'owner@beta.test', b.id);
  emp = await signIn('emp@t.test'); owner = await signIn('owner@acme.test'); other = await signIn('owner@beta.test');
  await connectMailboxes(customerId);
  const p1 = await verifiedProspect(customerId, 'meera@lotus.test');
  const p2 = await verifiedProspect(customerId, 'arun@neem.test', { personName: 'Arun Das', companyName: 'Neem Hospitals' });
  const camp = await emp.post('/api/campaigns').send({ customerId, name: 'Outreach' });
  await emp.put(`/api/campaigns/${camp.body.campaign.id}/recipients`).send({ prospectIds: [p1.id, p2.id] });
  await emp.put(`/api/campaigns/${camp.body.campaign.id}`).send({ steps: [{ delayDays: 0, subject: 'Clinic software', body: 'Hi {{firstName|there}}, a short note about clinic software.' }, { delayDays: 3, subject: 'Re: Clinic software', body: 'Following up, {{firstName|there}}.' }], quietStartHour: 0, quietEndHour: 0, sendWeekends: true });
  await emp.post(`/api/campaigns/${camp.body.campaign.id}/prepare`);
  await emp.post(`/api/campaigns/${camp.body.campaign.id}/approve`);
  await queueDueEmails(); await drain(undefined, 100);
});

describe('Acceptance test 7: replies are synchronised through IMAP, classified and shown in the inbox', () => {
  it('imports replies to our threads, ignores unrelated mail, and stops follow-ups', async () => {
    const d = await db();
    const sent = await d.emailMessage.findFirstOrThrow({ where: { toAddr: 'meera@lotus.test', direction: 'OUT' } });
    mailMock.inbox.push(
      inbound({ uid: 11, from: 'meera@lotus.test', fromName: 'Meera Iyer', inReplyTo: sent.messageId, subject: 'Re: Clinic software', text: 'Yes, interested. Can we schedule a call on Thursday?\n\nOn Mon, Ravi wrote:\n> Hi Meera' }),
      inbound({ uid: 12, from: 'newsletter@shop.test', subject: 'Big sale', text: 'Buy now' }),
      inbound({ uid: 13, from: 'arun@neem.test', subject: 'Automatic reply', text: 'I am out of office until Monday', autoSubmitted: true }),
    );
    expect((await emp.post('/api/inbox/sync').send({ customerId })).status).toBe(202);
    await drain(undefined, 100);
    expect(await d.emailMessage.count({ where: { fromAddr: 'newsletter@shop.test' } })).toBe(0);
    const rec = await d.campaignRecipient.findFirstOrThrow({ where: { email: 'meera@lotus.test' } });
    expect(rec.status).toBe('REPLIED');
    const auto = await d.campaignRecipient.findFirstOrThrow({ where: { email: 'arun@neem.test' } });
    expect(auto.status).toBe('ACTIVE'); // an out-of-office is not a person replying
    const conn = await d.connection.findFirstOrThrow({ where: { customerId, kind: 'IMAP' } });
    expect((conn.meta as any).lastUid).toBe(13);
  });

  it('classifies the reply and turns a positive outbound reply into an interested lead', async () => {
    const r = await emp.get(`/api/inbox/threads?customerId=${customerId}`);
    const t = r.body.threads.find((x: any) => x.contactEmail === 'meera@lotus.test');
    expect(t.classification).toBe('MEETING');
    expect(t.unread).toBe(true);
    const full = await emp.get(`/api/inbox/threads/${t.id}`);
    expect(full.body.messages.at(-1).bodyText).not.toContain('> Hi Meera'); // quoted text removed
    const d = await db();
    const lead = await d.lead.findFirstOrThrow({ where: { email: 'meera@lotus.test' } });
    expect(lead.source).toBe('OUTBOUND_EMAIL');
    expect((await d.prospect.findFirstOrThrow({ where: { email: 'meera@lotus.test' } })).status).toBe('INTERESTED');
  });

  it('a second sync imports nothing twice', async () => {
    const d = await db();
    const n = await d.emailMessage.count({ where: { direction: 'IN' } });
    await emp.post('/api/inbox/sync').send({ customerId });
    await d.job.updateMany({ where: { type: 'inbox.sync', status: 'SUCCEEDED' }, data: { dedupeKey: null } });
    await (await import('../src/api/lib/inbox.js')).syncMailbox(customerId);
    expect(await d.emailMessage.count({ where: { direction: 'IN' } })).toBe(n);
  });

  it('a reply asking to unsubscribe suppresses the address', async () => {
    const d = await db();
    mailMock.inbox.push(inbound({ uid: 20, from: 'arun@neem.test', subject: 'Re: Clinic software', text: 'Please remove me from your list.' }));
    await (await import('../src/api/lib/inbox.js')).syncMailbox(customerId);
    await drain(undefined, 50);
    expect(await d.suppression.count({ where: { customerId, email: 'arun@neem.test' } })).toBe(1);
  });

  it('a bounce message marks the email bounced and suppresses the address', async () => {
    const d = await db();
    await verifiedProspect(customerId, 'gone@old.test');
    const t = await d.emailThread.create({ data: { customerId, subject: 'x', contactEmail: 'gone@old.test' } });
    const m = await d.emailMessage.create({ data: { customerId, threadId: t.id, direction: 'OUT', fromAddr: 'sales@acme.test', toAddr: 'gone@old.test', subject: 'x', bodyText: 'x', status: 'SENT', messageId: '<orig@acme.test>' } });
    mailMock.inbox.push(inbound({ uid: 30, from: 'mailer-daemon@mx.test', subject: 'Delivery Status Notification (Failure)', text: 'Final-Recipient: rfc822; gone@old.test', isBounce: true, bouncedRecipient: 'gone@old.test', inReplyTo: '<orig@acme.test>' }));
    await (await import('../src/api/lib/inbox.js')).syncMailbox(customerId);
    expect((await d.emailMessage.findUniqueOrThrow({ where: { id: m.id } })).status).toBe('BOUNCED');
    expect(await d.suppression.count({ where: { customerId, email: 'gone@old.test', reason: 'BOUNCE' } })).toBe(1);
  });
});

describe('Acceptance test 4: the customer opens an enquiry and replies through the configured mailbox', () => {
  it('replies from the customer login, recording the real SMTP result', async () => {
    const d = await db();
    const f = await emp.post('/api/forms').send({ customerId, name: 'Consult', headline: 'Talk to us', successMessage: 'Thanks', consentText: 'I agree that Acme Software may contact me about this enquiry.', fields: [{ key: 'fullName', type: 'text', label: 'Name', required: true }, { key: 'email', type: 'email', label: 'Email', required: true }, { key: 'requirements', type: 'textarea', label: 'Needs', required: true }] });
    const app = await getApp();
    const g = await request(app).get(`/api/public/forms/${f.body.form.slug}`);
    await request(app).post(`/api/public/forms/${f.body.form.slug}/submit`).send({ _t: g.body.token, consent: true, fullName: 'Kiran Rao', email: 'kiran@rao.test', requirements: 'A booking app for our salon chain' });
    const lead = await d.lead.findFirstOrThrow({ where: { email: 'kiran@rao.test' } });
    mailMock.sent = [];
    const r = await owner.post('/api/inbox/compose').send({ leadId: lead.id, subject: 'Your booking app enquiry', body: 'Hi Kiran, thanks for reaching out. Are you free for a call tomorrow?', requestId: 'req-123456' });
    expect(r.status).toBe(201);
    expect(r.body.message.status).toBe('SENT');
    expect(mailMock.sent.map((m) => m.to)).toEqual(['kiran@rao.test']);
    const again = await owner.post('/api/inbox/compose').send({ leadId: lead.id, subject: 'Your booking app enquiry', body: 'duplicate click', requestId: 'req-123456' });
    expect(again.body.message.id).toBe(r.body.message.id);
    expect(mailMock.sent).toHaveLength(1);
    expect(await d.leadActivity.count({ where: { leadId: lead.id, kind: 'EMAIL_OUT' } })).toBe(1);
  });

  it('shows a failure honestly when the mail server rejects the login', async () => {
    const d = await db();
    const lead = await d.lead.findFirstOrThrow({ where: { email: 'kiran@rao.test' } });
    mailMock.failSmtp = 'auth';
    const r = await owner.post('/api/inbox/compose').send({ leadId: lead.id, subject: 'Hello', body: 'Hello again', requestId: 'req-failure-1' });
    expect(r.body.message.status).toBe('FAILED');
  });

  it('another customer cannot read these conversations', async () => {
    const t = await (await db()).emailThread.findFirstOrThrow({ where: { customerId } });
    expect((await other.get(`/api/inbox/threads/${t.id}`)).status).toBe(404);
    expect((await other.get('/api/inbox/threads')).body.threads).toHaveLength(0);
  });
});
