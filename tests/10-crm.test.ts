import { describe, it, expect, beforeAll } from 'vitest';
import { resetDb, makeUser, makeCustomer, assign, signIn } from './helpers.js';
import { db } from '../src/api/lib/core.js';
import { applyClassification } from '../src/api/lib/inbox.js';

let emp: Awaited<ReturnType<typeof signIn>>, owner: Awaited<ReturnType<typeof signIn>>, other: Awaited<ReturnType<typeof signIn>>;
let customerId: string; let leadId: string;

beforeAll(async () => {
  await resetDb();
  const c = await makeCustomer('Acme Software'); customerId = c.id;
  const b = await makeCustomer('Beta Realty');
  const e = await makeUser('EMPLOYEE', 'emp@t.test'); await assign(c.id, e.id);
  await makeUser('CUSTOMER', 'owner@acme.test', c.id);
  await makeUser('CUSTOMER', 'owner@beta.test', b.id);
  emp = await signIn('emp@t.test'); owner = await signIn('owner@acme.test'); other = await signIn('owner@beta.test');
  const d = await db();
  const p = await d.prospect.create({ data: { customerId, dedupeKey: 'lotus.test', companyName: 'Lotus Clinic', personName: 'Meera Iyer', email: 'meera@lotus.test', emailStatus: 'VALID', requirement: 'Clinic management software for 3 branches', status: 'REPLIED' } });
  const t = await d.emailThread.create({ data: { customerId, subject: 'Re: Clinic software', contactEmail: 'meera@lotus.test', contactName: 'Meera Iyer', prospectId: p.id } });
  await d.emailMessage.create({ data: { customerId, threadId: t.id, direction: 'IN', fromAddr: 'meera@lotus.test', toAddr: 'sales@acme.test', subject: 'Re: Clinic software', bodyText: 'Interested, let us talk.', status: 'RECEIVED', messageId: '<r1@lotus.test>' } });
  await applyClassification(t.id, 'INTERESTED', 'PERSON');
  leadId = (await d.lead.findFirstOrThrow({ where: { email: 'meera@lotus.test' } })).id;
});

describe('Acceptance test 8: an interested lead is qualified and moved into the customer\'s CRM pipeline', () => {
  it('the interested outbound lead appears in the customer\'s leads', async () => {
    const r = await owner.get('/api/leads');
    const lead = r.body.leads.find((l: any) => l.id === leadId);
    expect(lead.source).toBe('OUTBOUND_EMAIL');
    expect(lead.stage).toBe('NEW_ENQUIRY');
  });

  it('qualification requires the requirement to be confirmed', async () => {
    expect((await owner.post(`/api/leads/${leadId}/stage`).send({ stage: 'QUALIFIED' })).status).toBe(400);
    const r = await owner.post(`/api/leads/${leadId}/stage`).send({ stage: 'QUALIFIED', requirementConfirmed: true });
    expect(r.status).toBe(200);
    expect(r.body.lead.qualifiedAt).toBeTruthy();
    expect((await (await db()).prospect.findFirstOrThrow({ where: { email: 'meera@lotus.test' } })).status).toBe('CONVERTED');
  });

  it('moves through the pipeline with notes, a meeting, a deal value, and closes as won', async () => {
    expect((await owner.post(`/api/leads/${leadId}/notes`).send({ body: 'Budget approved for Q1.' })).status).toBe(201);
    const m = await owner.post(`/api/leads/${leadId}/tasks`).send({ kind: 'MEETING', title: 'Demo with Meera', dueAt: new Date(Date.now() + 86400_000).toISOString(), durationMin: 30, location: 'Google Meet' });
    expect(m.status).toBe(201);
    const ics = await owner.get(`/api/leads/tasks/${m.body.task.id}/ics`);
    expect(ics.text).toContain('BEGIN:VEVENT');
    expect((await owner.patch(`/api/leads/${leadId}`).send({ dealValue: 450000, currency: 'INR' })).status).toBe(200);
    for (const stage of ['PROPOSAL', 'NEGOTIATION', 'WON']) expect((await owner.post(`/api/leads/${leadId}/stage`).send({ stage })).status).toBe(200);
    const p = await owner.get('/api/leads/pipeline');
    const won = p.body.stages.find((s: any) => s.stage === 'WON');
    expect(won.count).toBe(1);
    expect(won.value).toBe(450000);
    const detail = await owner.get(`/api/leads/${leadId}`);
    expect(detail.body.activities.filter((x: any) => x.kind === 'STAGE')).toHaveLength(4);
    expect(detail.body.threads[0].messages[0].bodyText).toContain('Interested');
  });

  it('a lost deal needs a reason', async () => {
    const d = await db();
    const l = await d.lead.create({ data: { customerId, source: 'MANUAL', name: 'Test', requirement: 'x' } });
    expect((await emp.post(`/api/leads/${l.id}/stage`).send({ stage: 'LOST' })).status).toBe(400);
    expect((await emp.post(`/api/leads/${l.id}/stage`).send({ stage: 'LOST', lostReason: 'Chose a cheaper vendor' })).status).toBe(200);
  });

  it('acceptance test 9: another customer cannot see these leads, notes or pipeline', async () => {
    expect((await other.get(`/api/leads/${leadId}`)).status).toBe(404);
    expect((await other.get('/api/leads')).body.leads).toHaveLength(0);
    expect((await other.get('/api/leads/pipeline')).body.stages.every((s: any) => s.count === 0)).toBe(true);
    expect((await other.post(`/api/leads/${leadId}/notes`).send({ body: 'x' })).status).toBe(404);
    expect((await other.get(`/api/leads?customerId=${customerId}`)).status).toBe(404);
  });

  it('the customer can erase a lead\'s personal data', async () => {
    expect((await emp.post(`/api/leads/${leadId}/erase`)).status).toBe(403);
    expect((await owner.post(`/api/leads/${leadId}/erase`)).status).toBe(200);
    const l = await (await db()).lead.findUniqueOrThrow({ where: { id: leadId } });
    expect(l.email).toBeNull();
    expect(l.name).toBe('Erased contact');
  });
});
