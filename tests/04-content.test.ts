import { describe, it, expect, beforeAll } from 'vitest';
import { resetDb, makeUser, makeCustomer, assign, signIn, enableProviders } from './helpers.js';
import { db } from '../src/api/lib/core.js';
import { drain } from '../src/api/jobs/runner.js';

let emp: Awaited<ReturnType<typeof signIn>>, cust: Awaited<ReturnType<typeof signIn>>, other: Awaited<ReturnType<typeof signIn>>;
let customerId: string;

beforeAll(async () => {
  await resetDb();
  await enableProviders();
  const c = await makeCustomer('Acme Clinics');
  const b = await makeCustomer('Beta Realty');
  customerId = c.id;
  const e = await makeUser('EMPLOYEE', 'emp@t.test');
  await assign(c.id, e.id);
  await makeUser('CUSTOMER', 'owner@acme.test', c.id);
  await makeUser('CUSTOMER', 'owner@beta.test', b.id);
  emp = await signIn('emp@t.test'); cust = await signIn('owner@acme.test'); other = await signIn('owner@beta.test');
});

describe('AI content, images and approval (part of acceptance test 2)', () => {
  let contentId: string;
  it('generates three distinct concepts from the brand profile', async () => {
    const r = await emp.post('/api/content/generate').send({ customerId, type: 'LINKEDIN_POST', objective: 'Invite clinic owners to a free consultation', count: 3 });
    expect(r.status).toBe(202);
    await drain();
    const g = await emp.get(`/api/content/generations/${r.body.generation.id}`);
    expect(g.body.generation.status).toBe('SUCCEEDED');
    expect(g.body.generation.output.concepts).toHaveLength(3);
    const ledger = await (await db()).usageLedger.findMany({ where: { customerId } });
    expect(ledger).toHaveLength(1);
    expect(ledger[0].status).toBe('SETTLED');
    expect(ledger[0].calls).toBe(1);
    const d = await emp.post('/api/content/from-concept').send({ generationId: r.body.generation.id, index: 1 });
    expect(d.status).toBe(201);
    contentId = d.body.content.id;
  });

  it('generates image variations, each metered once even if the job runs twice', async () => {
    const r = await emp.post('/api/designs/images').send({ customerId, contentId, direction: { subject: 'A doctor talking with a patient', composition: 'right third', setting: 'clinic', lighting: 'daylight', palette: 'teal', textSpace: 'left' }, aspect: '1:1', quality: 'low', variations: 2 });
    expect(r.status).toBe(202);
    await drain();
    const d = await db();
    await d.job.updateMany({ where: { type: 'creative.images' }, data: { status: 'QUEUED', runAt: new Date() } }); // simulate redelivery
    await drain();
    const imgs = await d.asset.findMany({ where: { customerId, kind: 'GENERATED_IMAGE' } });
    expect(imgs).toHaveLength(2);
    expect((await d.contentItem.findUniqueOrThrow({ where: { id: contentId } })).mediaAssetIds).toHaveLength(1); // first image attached automatically
    const charges = await d.usageLedger.findMany({ where: { customerId, kind: 'AI_IMAGE' } });
    expect(charges).toHaveLength(2);
    expect(charges.every((c) => c.calls === 1)).toBe(true);
    const design = await emp.post('/api/designs').send({ customerId, contentId, aspect: '1:1', template: 'editorial', imageAssetId: imgs[0].id });
    expect(design.status).toBe(201);
    expect(design.body.design.document.layers.some((l: any) => l.type === 'image')).toBe(true);
  });

  it('an employee cannot approve; the customer approves; editing afterwards withdraws approval', async () => {
    expect((await emp.post(`/api/content/${contentId}/submit`).send({})).status).toBe(200);
    expect((await emp.post(`/api/content/${contentId}/approve`).send({})).status).toBe(403);
    expect((await other.post(`/api/content/${contentId}/approve`).send({})).status).toBe(404);
    expect((await cust.post(`/api/content/${contentId}/approve`).send({})).status).toBe(200);
    const edit = await emp.patch(`/api/content/${contentId}`).send({ caption: 'Changed after approval' });
    expect(edit.body.content.status).toBe('DRAFT');
    expect((await emp.post(`/api/content/${contentId}/schedule`).send({ scheduledAt: new Date(Date.now() + 86400_000).toISOString() })).status).toBe(409);
  });

  it('budget limits block paid generation before any provider call', async () => {
    const d = await db();
    await d.customer.update({ where: { id: customerId }, data: { monthlyAiBudgetUsd: 0 } });
    const r = await emp.post('/api/content/generate').send({ customerId, type: 'EDUCATIONAL', objective: 'Explain preventive check-ups', count: 1 });
    await drain();
    const g = await emp.get(`/api/content/generations/${r.body.generation.id}`);
    expect(g.body.generation.status).toBe('BLOCKED');
    expect(g.body.generation.error).toMatch(/AI budget/);
    await d.customer.update({ where: { id: customerId }, data: { monthlyAiBudgetUsd: 20 } });
  });

  it('renders a marketing video with FFmpeg', async () => {
    const r = await emp.post('/api/videos').send({ customerId, objective: 'Show online booking', seconds: 10, aspect: '1:1' });
    await drain();
    const v = await emp.get(`/api/videos/${r.body.video.id}`);
    expect(v.body.video.scenes.length).toBeGreaterThanOrEqual(3);
    const scenes = v.body.video.scenes.slice(0, 2).map((s: any) => ({ ...s, durationSec: 2 }));
    expect((await emp.put(`/api/videos/${v.body.video.id}`).send({ scenes })).status).toBe(200);
    expect((await emp.post(`/api/videos/${v.body.video.id}/render`)).status).toBe(202);
    await drain();
    const done = await emp.get(`/api/videos/${v.body.video.id}`);
    expect(done.body.video.status).toBe('READY');
    const asset = await (await db()).asset.findUnique({ where: { id: done.body.video.outputAssetId } });
    expect(asset?.mime).toBe('video/mp4');
    expect(asset!.bytes).toBeGreaterThan(10_000);
  }, 120_000);

  it('another customer cannot see this customer’s posts or assets', async () => {
    expect((await other.get(`/api/content/${contentId}`)).status).toBe(404);
    expect((await other.get(`/api/assets?customerId=${customerId}`)).status).toBe(404);
    const img = await (await db()).asset.findFirstOrThrow({ where: { customerId } });
    expect((await other.get(`/api/assets/${img.id}/file`)).status).toBe(404);
    expect((await cust.get(`/api/assets/${img.id}/file`)).status).toBe(200);
  });
});

describe('Approving several posts at once', () => {
  const make = async (title: string, status: any = 'IN_REVIEW', owner = customerId) => (await db()).contentItem.create({ data: { customerId: owner, type: 'LINKEDIN_POST', title, caption: `${title} caption`, status } });
  const ref = (c: { id: string; updatedAt: Date }) => ({ id: c.id, updatedAt: c.updatedAt.toISOString() });

  it('approves the chosen posts and leaves the others waiting', async () => {
    const [a, b, c] = [await make('Bulk A'), await make('Bulk B'), await make('Bulk C')];
    const r = await cust.post('/api/content/approve-selected').send({ items: [ref(a), ref(b), ref(a)] });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ approved: [a.id, b.id], failed: [] });
    const d = await db();
    const done = await d.contentItem.findUniqueOrThrow({ where: { id: a.id } });
    expect(done.status).toBe('APPROVED');
    expect(done.approvedHash).toBeTruthy();
    expect((await d.contentItem.findUniqueOrThrow({ where: { id: c.id } })).status).toBe('IN_REVIEW');
    expect(await d.contentEvent.count({ where: { contentId: a.id, action: 'APPROVED' } })).toBe(1);
  });

  it('skips drafts, changed posts and other customers\' posts, with a reason for each', async () => {
    const d = await db();
    const beta = await d.customer.findFirstOrThrow({ where: { name: 'Beta Realty' } });
    const [good, draft, changed, foreign] = [await make('Good'), await make('Draft', 'DRAFT'), await make('Changed'), await make('Foreign', 'IN_REVIEW', beta.id)];
    await d.contentItem.update({ where: { id: changed.id }, data: { caption: 'Edited after the customer opened the page', updatedAt: new Date(changed.updatedAt.getTime() + 5000) } });
    const r = await cust.post('/api/content/approve-selected').send({ items: [good, draft, changed, foreign].map(ref) });
    expect(r.body.approved).toEqual([good.id]);
    expect(r.body.failed.map((x: any) => x.id)).toEqual([draft.id, changed.id, foreign.id]);
    for (const x of [changed, foreign]) expect((await d.contentItem.findUniqueOrThrow({ where: { id: x.id } })).status).toBe('IN_REVIEW');
  });

  it('is only for the customer', async () => {
    const x = await make('Staff try');
    expect((await emp.post('/api/content/approve-selected').send({ items: [ref(x)] })).status).toBe(403);
  });
});
