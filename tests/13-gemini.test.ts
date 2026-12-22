import { describe, it, expect, beforeAll } from 'vitest';
import { resetDb, makeUser, makeCustomer, assign, signIn } from './helpers.js';
import { db } from '../src/api/lib/core.js';
import { drain } from '../src/api/jobs/runner.js';
import { setSetting, DEFAULT_SETTINGS } from '../src/api/lib/settings.js';

let emp: any; let customerId: string;
const body = () => ({ customerId, provider: 'gemini', direction: { subject: 'A clinic reception at dawn', composition: 'right third', setting: 'clinic', lighting: 'daylight', palette: 'teal', textSpace: 'left' }, aspect: '4:5', variations: 2 });

beforeAll(async () => {
  await resetDb();
  const c = await makeCustomer('Acme Clinics'); customerId = c.id;
  const e = await makeUser('EMPLOYEE', 'emp@t.test'); await assign(c.id, e.id);
  emp = await signIn('emp@t.test');
});

describe('Gemini image generation', () => {
  it('is blocked until a Super Admin approves Gemini with a budget', async () => {
    const r = await emp.post('/api/designs/images').send(body());
    await drain();
    const g = await (await db()).aiGeneration.findUniqueOrThrow({ where: { id: r.body.generation.id } });
    expect(g.status).toBe('BLOCKED');
    expect(g.error).toMatch(/gemini is not approved/i);
  });

  it('generates metered images once approved, recording the provider', async () => {
    await setSetting('providers', { ...DEFAULT_SETTINGS.providers, gemini: { enabled: true, monthlyBudgetUsd: 10 } });
    const r = await emp.post('/api/designs/images').send(body());
    await drain();
    const d = await db();
    const imgs = await d.asset.findMany({ where: { customerId, kind: 'GENERATED_IMAGE' } });
    expect(imgs).toHaveLength(2);
    expect(imgs.every((a) => (a.meta as any).provider === 'gemini')).toBe(true);
    const ledger = await d.usageLedger.findMany({ where: { customerId, provider: 'gemini', refId: r.body.generation.id } });
    expect(ledger).toHaveLength(2);
    expect(ledger.every((l) => l.calls === 1)).toBe(true);
  });
});
