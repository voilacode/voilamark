import { describe, it, expect, beforeAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { resetDb, makeUser, makeCustomer, assign, signIn, connectLinkedIn } from './helpers.js';
import { db } from '../src/api/lib/core.js';
import { drain } from '../src/api/jobs/runner.js';
import { linkedinMock } from '../src/api/lib/providers/linkedin.js';
import { approvalHash } from '../src/api/features/content/content.route.js';

let emp: any; let customerId: string; let postId: string;
let mp4: Buffer; let jpg: Buffer;

beforeAll(async () => {
  await resetDb(); linkedinMock.reset();
  const c = await makeCustomer('Acme Clinics'); customerId = c.id;
  const e = await makeUser('EMPLOYEE', 'emp@t.test'); await assign(c.id, e.id);
  emp = await signIn('emp@t.test');
  await connectLinkedIn(customerId);
  const tmp = path.join(os.tmpdir(), `vm-test-${Date.now()}.mp4`);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=320x320:rate=25', '-t', '2', '-pix_fmt', 'yuv420p', tmp]);
  mp4 = fs.readFileSync(tmp); fs.rmSync(tmp);
  jpg = await sharp({ create: { width: 800, height: 600, channels: 3, background: '#4477aa' } }).jpeg().toBuffer();
  postId = (await emp.post('/api/content').send({ customerId, type: 'LINKEDIN_POST', title: 'Own media', caption: 'Made outside VoilaMark' })).body.content.id;
});

describe('Upload your own images and video for a post', () => {
  it('accepts images and rejects files that are not images or videos', async () => {
    const r = await emp.post('/api/assets/media').field('customerId', customerId).attach('file', jpg, 'photo.jpg');
    expect(r.status).toBe(201);
    const bad = await emp.post('/api/assets/media').field('customerId', customerId).attach('file', Buffer.from('not a video'), 'clip.mp4');
    expect(bad.status).toBe(400);
  });

  it('accepts a video, checks it with ffprobe and creates a poster frame', async () => {
    const r = await emp.post('/api/assets/media').field('customerId', customerId).attach('file', mp4, 'clip.mp4');
    expect(r.status).toBe(201);
    expect(r.body.asset.mime).toBe('video/mp4');
    expect(r.body.poster).toBeTruthy();
    const ok = await emp.patch(`/api/content/${postId}`).send({ mediaAssetIds: [r.body.asset.id, r.body.poster.id] });
    expect(ok.status).toBe(200);
    expect(ok.body.content.media.map((m: any) => m.kind)).toEqual(['video', 'poster']);
  });

  it('refuses a video mixed with images', async () => {
    const d = await db();
    const v = await d.asset.findFirstOrThrow({ where: { customerId, kind: 'VIDEO' } });
    const i = await d.asset.findFirstOrThrow({ where: { customerId, kind: 'IMAGE' } });
    expect((await emp.patch(`/api/content/${postId}`).send({ mediaAssetIds: [v.id, i.id] })).status).toBe(400);
  });

  it('publishes the uploaded video to LinkedIn as a video post', async () => {
    const d = await db();
    const item = await d.contentItem.findUniqueOrThrow({ where: { id: postId } });
    await d.contentItem.update({ where: { id: postId }, data: { status: 'APPROVED', approvedAt: new Date(), approvedHash: approvalHash(item) } });
    expect((await emp.post(`/api/content/${postId}/schedule`).send({ scheduledAt: 'now' })).status).toBe(200);
    await drain();
    expect((await d.contentItem.findUniqueOrThrow({ where: { id: postId } })).status).toBe('PUBLISHED');
    expect(linkedinMock.posts[0].media).toMatch(/^urn:li:video:/);
  });
});
