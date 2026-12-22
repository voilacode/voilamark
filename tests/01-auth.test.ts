import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { resetDb, makeUser, makeCustomer, assign, signIn, getApp, PASSWORD } from './helpers.js';
import { db, sha256 } from '../src/api/lib/core.js';

let acme: any, beta: any;

beforeAll(async () => {
  await resetDb();
  acme = await makeCustomer('Acme Clinics');
  beta = await makeCustomer('Beta Realty');
  await makeUser('SUPER_ADMIN', 'admin@t.test');
  const emp = await makeUser('EMPLOYEE', 'emp@t.test');
  await makeUser('EMPLOYEE', 'other@t.test');
  await assign(acme.id, emp.id);
  await makeUser('CUSTOMER', 'owner@acme.test', acme.id);
  await makeUser('CUSTOMER', 'owner@beta.test', beta.id);
});

describe('authentication', () => {
  it('rejects wrong passwords with a generic message', async () => {
    const app = await getApp();
    const r = await request(app).post('/api/auth/login').set('x-vm-request', '1').send({ email: 'admin@t.test', password: 'nope-nope-nope' });
    expect(r.status).toBe(401);
    expect(r.body.message).toBe('Email or password is incorrect.');
  });

  it('signs in with an httpOnly cookie and stores only a hash of the token', async () => {
    const app = await getApp();
    const r = await request(app).post('/api/auth/login').set('x-vm-request', '1').send({ email: 'admin@t.test', password: PASSWORD });
    expect(r.status).toBe(200);
    const cookie = r.headers['set-cookie'][0];
    expect(cookie).toMatch(/vm_session=/);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);
    const token = decodeURIComponent(cookie.split(';')[0].split('=')[1]);
    const d = await db();
    const s = await d.session.findUnique({ where: { tokenHash: sha256(token) } });
    expect(s).toBeTruthy();
    expect(JSON.stringify(s)).not.toContain(token);
  });

  it('blocks mutating requests without the CSRF header', async () => {
    const app = await getApp();
    const r = await request(app).post('/api/auth/login').send({ email: 'admin@t.test', password: PASSWORD });
    expect(r.status).toBe(403);
  });

  it('invalidates the session on sign-out', async () => {
    const s = await signIn('emp@t.test');
    expect((await s.get('/api/auth/me')).status).toBe(200);
    await s.post('/api/auth/logout');
    expect((await s.get('/api/auth/me')).status).toBe(401);
  });

  it('revokes existing sessions when an account is deactivated', async () => {
    const victim = await signIn('other@t.test');
    const admin = await signIn('admin@t.test');
    const d = await db();
    const u = await d.user.findUniqueOrThrow({ where: { email: 'other@t.test' } });
    expect((await admin.patch(`/api/team/${u.id}`).send({ isActive: false })).status).toBe(200);
    expect((await victim.get('/api/auth/me')).status).toBe(401);
  });
});

describe('roles and tenant isolation', () => {
  it('only the Super Admin can enroll customers', async () => {
    const emp = await signIn('emp@t.test');
    expect((await emp.post('/api/customers').send({ name: 'X', industry: 'Retail' })).status).toBe(403);
    const cust = await signIn('owner@acme.test');
    expect((await cust.post('/api/customers').send({ name: 'X', industry: 'Retail' })).status).toBe(403);
  });

  it('an employee sees only assigned customers', async () => {
    const emp = await signIn('emp@t.test');
    const r = await emp.get('/api/customers');
    expect(r.body.customers.map((c: any) => c.name)).toEqual(['Acme Clinics']);
    expect((await emp.get(`/api/customers/${beta.id}`)).status).toBe(404);
  });

  it('a customer can read only its own workspace and gets no staff-only fields', async () => {
    const cust = await signIn('owner@acme.test');
    const own = await cust.get(`/api/customers/${acme.id}`);
    expect(own.status).toBe(200);
    expect(own.body.customer.monthlyCredits).toBeUndefined();
    expect((await cust.get(`/api/customers/${beta.id}`)).status).toBe(404);
    expect((await cust.get('/api/customers')).status).toBe(403);
  });

  it('the old user-admin template routes do not exist', async () => {
    const emp = await signIn('emp@t.test');
    expect((await emp.get('/api/user/admin/list')).status).toBe(404);
  });
});
