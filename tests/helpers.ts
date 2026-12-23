import request from 'supertest';
import bcrypt from 'bcrypt';
import type { Express } from 'express';
import { db } from '../src/api/lib/core.js';
import { createApp } from '../src/api/app.js';
import { setSetting, DEFAULT_SETTINGS } from '../src/api/lib/settings.js';

let app: Express | null = null;
export async function getApp() {
  if (!app) app = await createApp();
  return app;
}

/** Empties every table in the test database (never runs elsewhere: see global-setup). */
export async function resetDb() {
  const d = await db();
  const url = process.env.DATABASE_URL || '';
  if (!url.endsWith('_test')) throw new Error('resetDb refused: not a test database');
  const tables = await d.$queryRaw<{ tablename: string }[]>`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  await d.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
}

const HASH = bcrypt.hashSync('Test-Password-123', 4);
export const PASSWORD = 'Test-Password-123';

export async function makeUser(role: 'SUPER_ADMIN' | 'EMPLOYEE' | 'CUSTOMER', email: string, customerId?: string) {
  const d = await db();
  return d.user.create({ data: { email, name: email.split('@')[0], role, customerId, passwordHash: HASH } });
}

export async function makeCustomer(name: string, extra: any = {}) {
  const d = await db();
  return d.customer.create({
    data: {
      name, slug: name.toLowerCase().replace(/\W+/g, '-'), industry: 'Software & IT services', website: 'https://example.com', status: 'ACTIVE',
      services: { content: true, publishing: true, forms: true, discovery: true, campaigns: true },
      monthlyCredits: 500, monthlyAiBudgetUsd: 20, monthlySearchLimit: 50, monthlyEmailLimit: 500, monthlyPostLimit: 50,
      brand: { create: { colors: ['#5145CD', '#141C2C'], writingTone: 'Clear and confident', services: [{ name: 'Custom software', description: 'Web and mobile apps' }], targetIndustries: ['Healthcare'], locations: ['Hyderabad'], jobRoles: ['Clinic administrator'] } },
      ...extra,
    },
  });
}

export async function assign(customerId: string, userId: string, isLead = true) {
  const d = await db();
  return d.customerAssignment.create({ data: { customerId, userId, isLead } });
}

export async function enableProviders() {
  await setSetting('providers', {
    ...DEFAULT_SETTINGS.providers,
    openai: { enabled: true, monthlyBudgetUsd: 50 },
    serper: { enabled: true, monthlyBudgetUsd: 5 },
  });
}

/** A signed-in supertest agent that sends the CSRF header on every request. */
export async function signIn(email: string, password = PASSWORD) {
  const a = request.agent(await getApp());
  const r = await a.post('/api/auth/login').set('x-vm-request', '1').send({ email, password });
  if (r.status !== 200) throw new Error(`sign-in failed for ${email}: ${r.status} ${JSON.stringify(r.body)}`);
  const wrap = (m: 'get' | 'post' | 'put' | 'patch' | 'delete') => (url: string) => (a as any)[m](url).set('x-vm-request', '1');
  return { agent: a, get: wrap('get'), post: wrap('post'), put: wrap('put'), patch: wrap('patch'), del: wrap('delete') };
}

export async function connectLinkedIn(customerId: string, opts: { expiresAt?: Date } = {}) {
  const { encryptSecret } = await import('../src/api/lib/core.js');
  const d = await db();
  return d.connection.upsert({
    where: { customerId_kind: { customerId, kind: 'LINKEDIN' } },
    create: { customerId, kind: 'LINKEDIN', status: 'CONNECTED', account: 'Mock Member', scopes: ['openid', 'w_member_social'], expiresAt: opts.expiresAt ?? new Date(Date.now() + 50 * 86400_000), secretEnc: encryptSecret({ accessToken: 'tok' }, `${customerId}:LINKEDIN`), meta: { authors: [{ urn: 'urn:li:person:mock123', name: 'Mock Member', type: 'PERSON' }], defaultAuthor: 'urn:li:person:mock123' } },
    update: { status: 'CONNECTED', expiresAt: opts.expiresAt ?? new Date(Date.now() + 50 * 86400_000), secretEnc: encryptSecret({ accessToken: 'tok' }, `${customerId}:LINKEDIN`) },
  });
}

/** Creates an approved post directly (bypasses AI) for publishing tests. */
export async function approvedPost(customerId: string, title = 'Approved post', extra: any = {}) {
  const { approvalHash } = await import('../src/api/features/content/content.route.js');
  const d = await db();
  const base = { caption: `${title} caption`, hashtags: ['health'], mediaAssetIds: [] as string[], headline: null, ctaUrl: null };
  return d.contentItem.create({ data: { customerId, type: 'LINKEDIN_POST', title, ...base, ...extra, status: 'APPROVED', approvedAt: new Date(), approvedHash: approvalHash({ ...base, ...extra }) } });
}

/** Agency mail server (shared) + the customer's sender address + a reply mailbox (IMAP). */
export async function connectMailboxes(customerId: string) {
  const { encryptSecret } = await import('../src/api/lib/core.js');
  const { saveMailServer } = await import('../src/api/lib/sender.js');
  await saveMailServer({ host: 'smtp.agency.test', port: 587, secure: false, user: 'postmaster@agency.test', password: 'agency-pw' }, { checkedAt: new Date().toISOString(), lastError: null });
  const d = await db();
  await d.connection.upsert({
    where: { customerId_kind: { customerId, kind: 'SMTP' } },
    create: { customerId, kind: 'SMTP', status: 'CONNECTED', account: 'sales@acme.test', meta: { fromEmail: 'sales@acme.test', fromName: 'Ravi at Acme', shared: true } },
    update: { status: 'CONNECTED' },
  });
  await d.connection.upsert({
    where: { customerId_kind: { customerId, kind: 'IMAP' } },
    create: { customerId, kind: 'IMAP', status: 'CONNECTED', account: 'sales@acme.test', secretEnc: encryptSecret({ password: 'pw', user: 'sales@acme.test' }, `${customerId}:IMAP`), meta: { host: 'imap.acme.test', port: 993, secure: true, user: 'sales@acme.test' } },
    update: { status: 'CONNECTED' },
  });
}

export async function verifiedProspect(customerId: string, email: string, extra: any = {}) {
  const d = await db();
  return d.prospect.create({ data: { customerId, dedupeKey: email.split('@')[1] + Math.random(), companyName: extra.companyName ?? 'Lotus Clinic', domain: email.split('@')[1], personName: extra.personName ?? 'Meera Iyer', email, emailStatus: 'VALID', emailSourceUrl: `https://${email.split('@')[1]}/contact`, requirement: extra.requirement ?? 'clinic management software', status: 'VERIFIED', fitScore: 80, intentScore: 70, confidenceScore: 85, ...extra } });
}
