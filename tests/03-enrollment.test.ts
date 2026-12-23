import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { resetDb, makeUser, signIn, getApp, enableProviders, PASSWORD } from './helpers.js';
import { db } from '../src/api/lib/core.js';
import { drain } from '../src/api/jobs/runner.js';

let admin: Awaited<ReturnType<typeof signIn>>;
let empId: string;

beforeAll(async () => {
  await resetDb();
  await makeUser('SUPER_ADMIN', 'admin@t.test');
  empId = (await makeUser('EMPLOYEE', 'emp@t.test')).id;
  admin = await signIn('admin@t.test');
});

describe('Acceptance test 1: enroll a customer, create its login, configure the brand, assign an employee', () => {
  let id: string;

  it('step 1 creates the workspace', async () => {
    const r = await admin.post('/api/customers').send({ name: 'Sunrise Clinics', industry: 'Healthcare & clinics', website: 'https://sunrise.example.org', contactEmail: 'owner@sunrise.test' });
    expect(r.status).toBe(201);
    id = r.body.customer.id;
    expect(r.body.customer.status).toBe('ONBOARDING');
  });

  it('steps 2–3 save brand and target audience', async () => {
    const r = await admin.put(`/api/customers/${id}/brand`).send({ colors: ['#0E7C66', '#141C2C'], writingTone: 'Warm and reassuring', visualStyles: ['Clinical and trustworthy'], objectives: ['Generate qualified enquiries'], targetIndustries: ['Corporate offices'], locations: ['Hyderabad'], jobRoles: ['HR manager'], requirements: ['Employee health check-ups'], exclusions: ['Competitor clinics'] });
    expect(r.status).toBe(200);
    expect(r.body.brand.colors).toEqual(['#0E7C66', '#141C2C']);
  });

  it('rejects invalid brand colours', async () => {
    expect((await admin.put(`/api/customers/${id}/brand`).send({ colors: ['red'] })).status).toBe(400);
  });

  it('AI website analysis requires explicit authorization and produces a reviewable draft', async () => {
    expect((await admin.post(`/api/customers/${id}/analyze`).send({})).status).toBe(400);
    await enableProviders();
    await (await db()).customer.update({ where: { id }, data: { monthlyCredits: 50, monthlyAiBudgetUsd: 5 } });
    const r = await admin.post(`/api/customers/${id}/analyze`).send({ confirmAuthorized: true });
    expect(r.status).toBe(202);
    await drain();
    const a = await admin.get(`/api/customers/${id}/analysis`);
    expect(a.body.generation.error ?? 'none').toBe('none');
    expect(a.body.generation.status).toBe('SUCCEEDED');
    const c = await admin.get(`/api/customers/${id}`);
    expect(c.body.brand.aiDraft.summary).toContain('Test mode');
    expect(c.body.brand.summary).toBeNull(); // the draft never overwrites the profile on its own
  });

  it('step 4: a sender email alone is enough once the agency mail server is set', async () => {
    const d = await db();
    await d.appSetting.deleteMany({ where: { key: 'mailServer' } });
    // Without an agency mail server the sender is saved but marked as unable to send.
    let r = await admin.put('/api/connections/smtp').send({ customerId: id, fromEmail: 'Outreach@Sunrise.test', fromName: 'Sunrise Clinic' });
    expect(r.status).toBe(200);
    expect(r.body.connection.status).toBe('ERROR');
    expect(r.body.connection.account).toBe('outreach@sunrise.test');

    // The Super Admin sets the one agency server; its password is encrypted and never returned.
    const bad = await admin.put('/api/admin/mail-server').send({ host: 'smtp.fail.test', port: 587, secure: false, user: 'postmaster@agency.test', password: 'agency-secret-pass' });
    expect(bad.status).toBe(400);
    const ok = await admin.put('/api/admin/mail-server').send({ host: 'smtp.agency.test', port: 587, secure: false, user: 'postmaster@agency.test', password: 'agency-secret-pass' });
    expect(ok.status).toBe(200);
    expect(JSON.stringify(ok.body)).not.toContain('agency-secret-pass');
    const row = await d.appSetting.findUniqueOrThrow({ where: { key: 'mailServer' } });
    expect(JSON.stringify(row.value)).not.toContain('agency-secret-pass');
    expect(JSON.stringify((await admin.get('/api/admin/mail-server')).body)).not.toContain('agency-secret-pass');
    // Employees cannot change it.
    expect((await (await signIn('emp@t.test')).put('/api/admin/mail-server').send({ host: 'smtp.x.test', port: 587, secure: false, user: 'x', password: 'y' })).status).toBe(403);

    r = await admin.put('/api/connections/smtp').send({ customerId: id, fromEmail: 'outreach@sunrise.test', fromName: 'Sunrise Clinic', replyTo: 'frontdesk@sunrise.test' });
    expect(r.body.connection.status).toBe('CONNECTED');
    expect(r.body.connection.meta.replyTo).toBe('frontdesk@sunrise.test');
    const conn = await d.connection.findFirstOrThrow({ where: { customerId: id, kind: 'SMTP' } });
    expect(conn.secretEnc).toBeNull();
    expect((await admin.post('/api/connections/smtp/test').send({ customerId: id })).body.ok).toBe(true);

    const { senderFor } = await import('../src/api/lib/sender.js');
    const s = await senderFor(id);
    expect(s.fromEmail).toBe('outreach@sunrise.test');
    expect(s.smtp.host).toBe('smtp.agency.test');
    expect(s.smtp.replyTo).toBe('frontdesk@sunrise.test');

    // With a relay that only sends verified domains (Resend, Mailgun): an unverified customer
    // domain goes out from the agency address in the customer's name, replies to the customer.
    await admin.put('/api/admin/mail-server').send({ host: 'smtp.agency.test', port: 465, secure: true, user: 'resend', password: 'relay-key', fromEmail: 'noreply@mail.agency.test', domains: ['mail.agency.test'] });
    const v = await senderFor(id);
    expect(v.fromEmail).toBe('noreply@mail.agency.test');
    expect(v.smtp.fromName).toBe('Sunrise Clinic');
    expect(v.smtp.replyTo).toBe('frontdesk@sunrise.test');
    expect((await admin.get(`/api/connections?customerId=${id}`)).body.sendingAs).toMatchObject({ from: 'Sunrise Clinic <noreply@mail.agency.test>', replyTo: 'frontdesk@sunrise.test', viaAgency: true });
    // Once the customer's domain is verified, their own address is used.
    await admin.put('/api/admin/mail-server').send({ host: 'smtp.agency.test', port: 465, secure: true, user: 'resend', password: 'relay-key', fromEmail: 'noreply@mail.agency.test', domains: ['mail.agency.test', 'sunrise.test'] });
    expect((await senderFor(id)).fromEmail).toBe('outreach@sunrise.test');
  });

  it('a failing mailbox test is not saved', async () => {
    const r = await admin.put('/api/connections/imap').send({ customerId: id, host: 'imap.fail.test', port: 993, secure: true, user: 'x', password: 'y' });
    expect(r.status).toBe(400);
    expect(await (await db()).connection.count({ where: { customerId: id, kind: 'IMAP' } })).toBe(0);
  });

  it('LinkedIn OAuth uses a single-use state and stores the token encrypted', async () => {
    const s = await admin.post('/api/connections/linkedin/start').send({ customerId: id });
    expect(s.status).toBe(200);
    const state = new URL(s.body.url).searchParams.get('state')!;
    expect(new URL(s.body.url).searchParams.get('scope')).toContain('w_member_social');
    const app = await getApp();
    const cb = await request(app).get(`/api/connections/linkedin/callback?code=abc&state=${state}`);
    expect(cb.status).toBe(302);
    const row0 = await (await db()).connection.findFirst({ where: { customerId: id, kind: 'LINKEDIN' } });
    expect(row0?.lastError ?? 'none').toBe('none');
    expect(cb.headers.location).toContain('linkedin=connected');
    const replay = await request(app).get(`/api/connections/linkedin/callback?code=abc&state=${state}`);
    expect(replay.headers.location).toContain('linkedin=expired');
    const row = await (await db()).connection.findFirstOrThrow({ where: { customerId: id, kind: 'LINKEDIN' } });
    expect(row.status).toBe('CONNECTED');
    expect(row.secretEnc).not.toContain('mock-token');
  });

  it('step 5 sets services and limits, assigns an employee and creates the customer login', async () => {
    expect((await admin.put(`/api/customers/${id}/limits`).send({ services: { discovery: true, campaigns: true }, monthlyCredits: 200, monthlyAiBudgetUsd: 25, monthlySearchLimit: 100, monthlyEmailLimit: 1000, monthlyPostLimit: 30 })).status).toBe(200);
    expect((await admin.put(`/api/customers/${id}/team`).send({ members: [{ userId: empId, isLead: true }] })).status).toBe(200);
    const login = await admin.post(`/api/customers/${id}/logins`).send({ name: 'Dr Rao', email: 'rao@sunrise.test', password: 'Clinic-Login-2026' });
    expect(login.status).toBe(201);
    expect((await admin.post(`/api/customers/${id}/activate`)).status).toBe(200);
  });

  it('the employee now sees the customer and the customer can sign in to its own workspace only', async () => {
    const emp = await signIn('emp@t.test', PASSWORD);
    expect((await emp.get('/api/customers')).body.customers.map((c: any) => c.id)).toEqual([id]);
    const cust = await signIn('rao@sunrise.test', 'Clinic-Login-2026');
    const me = await cust.get('/api/auth/me');
    expect(me.body.customer.id).toBe(id);
    const audit = await (await db()).auditLog.findMany({ where: { customerId: id } });
    expect(audit.map((a) => a.action)).toEqual(expect.arrayContaining(['customer.enrolled', 'customer.team_updated', 'customer.login_created', 'customer.activated']));
  });
});
