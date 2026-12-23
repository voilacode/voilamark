import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import sharp from 'sharp';
import request from 'supertest';
import { resetDb, makeUser, makeCustomer, assign, signIn, approvedPost, getApp } from './helpers.js';
import { db } from '../src/api/lib/core.js';
import { drain } from '../src/api/jobs/runner.js';
import { metaMock } from '../src/api/lib/providers/meta.js';
import { saveImageUpload, publicMediaUrl } from '../src/api/lib/assets.js';

let emp: Awaited<ReturnType<typeof signIn>>;
let customerId: string;
let imageId: string;

async function connectMeta() {
  const s = await emp.post('/api/connections/meta/start').send({ customerId });
  expect(s.status).toBe(200);
  const url = new URL(s.body.url);
  expect(url.hostname).toBe('www.facebook.com');
  expect(url.searchParams.get('scope')).toContain('pages_manage_posts');
  expect(url.searchParams.get('scope')).toContain('instagram_content_publish');
  const app = await getApp();
  const cb = await request(app).get(`/api/connections/meta/callback?code=abc&state=${url.searchParams.get('state')}`);
  expect(cb.status).toBe(302);
  expect(cb.headers.location).toContain('meta=connected');
  return url.searchParams.get('state')!;
}

beforeAll(async () => {
  await resetDb();
  const c = await makeCustomer('Sunrise Clinic');
  customerId = c.id;
  const e = await makeUser('EMPLOYEE', 'emp@t.test');
  await assign(c.id, e.id);
  emp = await signIn('emp@t.test');
  const png = await sharp({ create: { width: 64, height: 64, channels: 4, background: '#5145CD' } }).png().toBuffer();
  imageId = (await saveImageUpload({ customerId, kind: 'IMAGE' as any, name: 'post.png', buffer: png })).id;
});
beforeEach(() => metaMock.reset());

describe('Facebook Pages and Instagram (official Meta API)', () => {
  it('one Facebook login connects the Pages and the linked Instagram account; tokens stay encrypted', async () => {
    const state = await connectMeta();
    const d = await db();
    const fb = await d.connection.findUniqueOrThrow({ where: { customerId_kind: { customerId, kind: 'FACEBOOK' } } });
    const ig = await d.connection.findUniqueOrThrow({ where: { customerId_kind: { customerId, kind: 'INSTAGRAM' } } });
    expect(fb.status).toBe('CONNECTED');
    expect((fb.meta as any).pages).toHaveLength(2);
    expect(ig.status).toBe('CONNECTED');
    expect(ig.account).toBe('@sunrise.clinic');
    expect(fb.secretEnc).not.toContain('page-token');
    const list = await emp.get(`/api/connections?customerId=${customerId}`);
    expect(JSON.stringify(list.body)).not.toContain('page-token');
    // The state is single-use.
    const again = await request(await getApp()).get(`/api/connections/meta/callback?code=abc&state=${state}`);
    expect(again.headers.location).toContain('meta=expired');
  });

  it('publishes to the chosen Facebook Page once, with hashtags', async () => {
    const p = await approvedPost(customerId, 'Paediatric wing', { platform: 'FACEBOOK', mediaAssetIds: [imageId] });
    expect((await emp.post(`/api/content/${p.id}/schedule`).send({ scheduledAt: 'now', authorUrn: '2020' })).status).toBe(200);
    await drain(); await drain();
    const item = await (await db()).contentItem.findUniqueOrThrow({ where: { id: p.id } });
    expect(item.status).toBe('PUBLISHED');
    expect(item.externalUrl).toContain('facebook.com');
    expect(metaMock.posts).toHaveLength(1);
    expect(metaMock.posts[0]).toMatchObject({ platform: 'FACEBOOK', target: '2020', media: ['image'] });
    expect(metaMock.posts[0].text).toContain('#health');
  });

  it('publishes to Instagram, and refuses an Instagram post without media', async () => {
    const empty = await approvedPost(customerId, 'No picture', { platform: 'INSTAGRAM' });
    const r = await emp.post(`/api/content/${empty.id}/schedule`).send({ scheduledAt: 'now' });
    expect(r.status).toBe(409);
    expect(r.body.message).toContain('image or a video');

    const p = await approvedPost(customerId, 'Check-up week', { platform: 'INSTAGRAM', mediaAssetIds: [imageId] });
    expect((await emp.post(`/api/content/${p.id}/schedule`).send({ scheduledAt: 'now' })).status).toBe(200);
    await drain();
    const item = await (await db()).contentItem.findUniqueOrThrow({ where: { id: p.id } });
    expect(item.status).toBe('PUBLISHED');
    expect(metaMock.posts[0]).toMatchObject({ platform: 'INSTAGRAM', target: '1789' });
  });

  it('a timeout after the publish request is UNCERTAIN, never posted twice', async () => {
    const p = await approvedPost(customerId, 'Timeout', { platform: 'FACEBOOK' });
    metaMock.failNext = 'timeout';
    await emp.post(`/api/content/${p.id}/schedule`).send({ scheduledAt: 'now' });
    await drain(); await drain();
    const item = await (await db()).contentItem.findUniqueOrThrow({ where: { id: p.id } });
    expect(item.status).toBe('UNCERTAIN');
    expect(item.lastError).toContain('Facebook');
    expect(metaMock.posts).toHaveLength(0);
  });

  it('switching the platform withdraws the approval', async () => {
    const p = await approvedPost(customerId, 'Switch');
    const r = await emp.patch(`/api/content/${p.id}`).send({ platform: 'FACEBOOK' });
    expect(r.status).toBe(200);
    expect(r.body.content.status).toBe('DRAFT');
    expect(r.body.content.platform).toBe('FACEBOOK');
  });

  it('older LinkedIn approvals stay valid (the platform is only hashed for Meta)', async () => {
    const p = await approvedPost(customerId, 'LinkedIn stays approved');
    const g = await emp.get(`/api/content/${p.id}`);
    expect(g.body.content.approvalCurrent).toBe(true);
  });

  it('signed media links serve a JPEG to Instagram and reject tampering', async () => {
    const url = new URL(publicMediaUrl(imageId));
    const app = await getApp();
    const ok = await request(app).get(url.pathname);
    expect(ok.status).toBe(200);
    expect(ok.headers['content-type']).toBe('image/jpeg');
    const bad = await request(app).get(url.pathname.replace(/.$/, (c) => (c === 'a' ? 'b' : 'a')));
    expect(bad.status).toBe(404);
  });
});
