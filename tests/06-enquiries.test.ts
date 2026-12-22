import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { resetDb, makeUser, makeCustomer, assign, signIn, getApp, enableProviders } from './helpers.js';
import { db } from '../src/api/lib/core.js';
import { drain } from '../src/api/jobs/runner.js';

let emp: Awaited<ReturnType<typeof signIn>>;
let acme: any, beta: any, empId: string, ownerId: string;
let slug: string;

beforeAll(async () => {
  await resetDb();
  await enableProviders();
  acme = await makeCustomer('Acme Clinics');
  beta = await makeCustomer('Beta Realty');
  empId = (await makeUser('EMPLOYEE', 'emp@t.test')).id;
  await assign(acme.id, empId);
  ownerId = (await makeUser('CUSTOMER', 'owner@acme.test', acme.id)).id;
  await makeUser('CUSTOMER', 'owner@beta.test', beta.id);
  emp = await signIn('emp@t.test');
  const f = await emp.post('/api/forms').send({
    customerId: acme.id, name: 'Consultation', campaign: 'March check-ups', platform: 'LINKEDIN', headline: 'Book a consultation', successMessage: 'Thanks, we will call you.',
    consentText: 'I agree that Acme Clinics may contact me about this enquiry.',
    fields: [{ key: 'fullName', type: 'text', label: 'Full name', required: true }, { key: 'company', type: 'text', label: 'Company', required: false }, { key: 'email', type: 'email', label: 'Business email', required: true }, { key: 'requirements', type: 'textarea', label: 'Requirements', required: true }],
  });
  expect(f.status).toBe(201);
  slug = f.body.form.slug;
});

async function submit(body: any) {
  const app = await getApp();
  const g = await request(app).get(`/api/public/forms/${slug}`);
  return request(app).post(`/api/public/forms/${slug}/submit?src=linkedin`).send({ _t: g.body.token, consent: true, ...body });
}

describe('Acceptance test 3: a public enquiry reaches the right customer immediately', () => {
  it('renders the branded form without signing in and without internal data', async () => {
    const r = await request(await getApp()).get(`/api/public/forms/${slug}`);
    expect(r.status).toBe(200);
    expect(r.body.brand.name).toBe('Acme Clinics');
    expect(JSON.stringify(r.body)).not.toContain(acme.id);
  });

  it('validates, stores the enquiry in the correct workspace, records source and notifies both sides', async () => {
    const r = await submit({ fullName: 'Meera Iyer', company: 'Lotus Tech', email: 'Meera@LotusTech.test', requirements: 'Health check-ups for 120 employees in April', utm_campaign: 'q1' });
    expect(r.status).toBe(201);
    const d = await db();
    const lead = await d.lead.findFirstOrThrow({ where: { email: 'meera@lotustech.test' } });
    expect(lead.customerId).toBe(acme.id);
    expect(lead.source).toBe('INBOUND_FORM');
    expect(lead.stage).toBe('NEW_ENQUIRY');
    expect(lead.campaign).toBe('March check-ups');
    expect(lead.platform).toBe('LINKEDIN');
    expect(lead.assignedToId).toBe(empId);
    const notes = await d.notification.findMany({ where: { customerId: acme.id, kind: 'ENQUIRY' } });
    expect(notes.map((n) => n.userId).sort()).toEqual([empId, ownerId].sort());
    const enquiry = await d.enquiry.findFirstOrThrow({ where: { leadId: lead.id } });
    expect(enquiry.consent).toBe(true);
    expect(enquiry.consentText).toContain('may contact me');
    expect(enquiry.ipHash).not.toContain('127.0.0.1');
    await drain();
    expect((await d.lead.findUniqueOrThrow({ where: { id: lead.id } })).aiSummary).toContain('Test mode');
  });

  it('does not create a second lead for the same enquiry within 24 hours', async () => {
    const r = await submit({ fullName: 'Meera Iyer', email: 'meera@lotustech.test', requirements: 'Health check-ups for 120 employees in April' });
    expect(r.status).toBe(200);
    const d = await db();
    expect(await d.lead.count({ where: { email: 'meera@lotustech.test' } })).toBe(1);
    expect(await d.enquiry.count({ where: { isDuplicate: true } })).toBe(1);
  });

  it('rejects missing consent and invalid email; drops honeypot submissions silently', async () => {
    expect((await submit({ consent: false, fullName: 'A', email: 'a@b.test', requirements: 'x' })).status).toBe(400);
    expect((await submit({ fullName: 'A', email: 'not-an-email', requirements: 'x' })).status).toBe(400);
    const bot = await submit({ fullName: 'Bot', email: 'bot@spam.test', requirements: 'buy now', website_url: 'http://spam' });
    expect(bot.status).toBe(200);
    expect(await (await db()).lead.count({ where: { email: 'bot@spam.test' } })).toBe(0);
  });

  it('rejects a forged form token', async () => {
    const r = await request(await getApp()).post(`/api/public/forms/${slug}/submit`).send({ _t: `${Date.now() - 10000}.deadbeef`, consent: true, fullName: 'X', email: 'x@y.test', requirements: 'z' });
    expect(r.status).toBe(400);
  });

  it('a switched-off form stops accepting submissions', async () => {
    const d = await db();
    const f = await d.enquiryForm.findUniqueOrThrow({ where: { slug } });
    await emp.post(`/api/forms/${f.id}/active`).send({ isActive: false });
    expect((await request(await getApp()).get(`/api/public/forms/${slug}`)).status).toBe(404);
    await emp.post(`/api/forms/${f.id}/active`).send({ isActive: true });
  });

  it('other customers never see the enquiry', async () => {
    const other = await signIn('owner@beta.test');
    expect((await other.get(`/api/forms?customerId=${acme.id}`)).status).toBe(404);
  });
});
