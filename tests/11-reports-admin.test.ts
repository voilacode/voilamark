import { describe, it, expect, beforeAll } from 'vitest';
import { resetDb, makeUser, makeCustomer, assign, signIn, approvedPost } from './helpers.js';
import { db } from '../src/api/lib/core.js';
import { drain } from '../src/api/jobs/runner.js';

let admin: any, emp: any, owner: any, other: any; let acme: any, beta: any;

beforeAll(async () => {
  await resetDb();
  acme = await makeCustomer('Acme Software'); beta = await makeCustomer('Beta Realty');
  await makeUser('SUPER_ADMIN', 'admin@t.test');
  const e = await makeUser('EMPLOYEE', 'emp@t.test'); await assign(acme.id, e.id);
  await makeUser('CUSTOMER', 'owner@acme.test', acme.id); await makeUser('CUSTOMER', 'owner@beta.test', beta.id);
  admin = await signIn('admin@t.test'); emp = await signIn('emp@t.test'); owner = await signIn('owner@acme.test'); other = await signIn('owner@beta.test');
  const d = await db();
  const p = await approvedPost(acme.id, 'Published one');
  await d.contentItem.update({ where: { id: p.id }, data: { status: 'PUBLISHED', publishedAt: new Date() } });
  await d.lead.create({ data: { customerId: acme.id, source: 'MANUAL', name: 'Won deal', stage: 'WON', closedAt: new Date(), dealValue: 200000 } });
  await d.usageLedger.create({ data: { customerId: acme.id, kind: 'AI_TEXT', provider: 'openai', costMicroUsd: 12345, credits: 2, status: 'SETTLED', idempotencyKey: 'x1' } });
});

describe('Reports and administration', () => {
  it('reports real figures for the customer and hide provider cost from customers', async () => {
    const r = await owner.get('/api/reports?days=30');
    expect(r.body.marketing.published).toBe(1);
    expect(r.body.sales.revenue).toBe(200000);
    expect(r.body.ai.credits).toBe(2);
    expect(r.body.ai.costUsd).toBeUndefined();
    const staff = await emp.get(`/api/reports?customerId=${acme.id}`);
    expect(staff.body.ai.costUsd).toBeCloseTo(0.012345);
  });

  it('acceptance test 9: another customer gets none of these figures and cannot request them', async () => {
    const r = await other.get('/api/reports?days=30');
    expect(r.body.marketing.published).toBe(0);
    expect(r.body.sales.revenue).toBe(0);
    expect((await other.get(`/api/reports?customerId=${acme.id}`)).status).toBe(404);
  });

  it('only the Super Admin can approve providers, see usage, the audit log and jobs', async () => {
    for (const path of ['/api/admin/integrations', '/api/admin/usage', '/api/admin/audit', '/api/admin/jobs']) {
      expect((await emp.get(path)).status).toBe(403);
      expect((await owner.get(path)).status).toBe(403);
      expect((await admin.get(path)).status).toBe(200);
    }
    expect((await emp.put('/api/admin/providers').send({ openai: { enabled: true, monthlyBudgetUsd: 1000 } })).status).toBe(403);
    expect((await admin.put('/api/admin/providers').send({ openai: { enabled: true, monthlyBudgetUsd: 25 } })).status).toBe(200);
    const audit = await admin.get('/api/admin/audit?action=admin.');
    expect(audit.body.entries[0].action).toBe('admin.providers_updated');
  });

  it('retention removes old raw discovery results and clears old enquiry answers', async () => {
    const d = await db();
    const s = await d.discoverySearch.create({ data: { customerId: acme.id, mode: 'GENERAL', brief: 'x', provider: 'serper' } });
    await d.discoveryResult.create({ data: { customerId: acme.id, searchId: s.id, url: 'https://old.test', urlHash: 'h1', title: 'old', query: 'q', createdAt: new Date(Date.now() - 400 * 86400_000) } });
    const f = await d.enquiryForm.create({ data: { customerId: acme.id, name: 'f', slug: 'oldform', headline: 'h', fields: [], consentText: 'c' } });
    await d.enquiry.create({ data: { customerId: acme.id, formId: f.id, data: { email: 'a@b.test' }, consent: true, consentText: 'c', dedupeHash: 'z', createdAt: new Date(Date.now() - 800 * 86400_000) } });
    expect((await admin.post('/api/admin/retention/run')).status).toBe(202);
    await drain();
    expect(await d.discoveryResult.count({ where: { urlHash: 'h1' } })).toBe(0);
    expect((await d.enquiry.findFirstOrThrow({ where: { formId: f.id } })).data).toEqual({});
  });
});
