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
