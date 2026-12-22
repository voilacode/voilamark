/**
 * Marketing videos: AI script and storyboard → scenes with images → FFmpeg render.
 */
import express from 'express';
import { z } from 'zod';
import { db, parse, route, error } from '../../lib/core.js';
import { requireAuth, staffOnly, actorOf, customerAccess, owned } from '../../lib/auth.js';
import { enqueue } from '../../lib/queue.js';
import { assetUrl } from '../../lib/assets.js';

const router = express.Router();
router.use(...requireAuth, staffOnly);

const json = (v: any) => ({ ...v, outputUrl: assetUrl(v.outputAssetId), scenes: (v.scenes as any[]).map((s) => ({ ...s, imageUrl: assetUrl(s.assetId) })) });

router.post('/', route(async (req, res) => {
  const a = actorOf(req);
  const body = parse(z.object({ customerId: z.string(), contentId: z.string().optional(), objective: z.string().trim().min(3).max(600), seconds: z.number().int().min(10).max(60).default(20), aspect: z.enum(['1:1', '4:5', '9:16', '16:9']).default('1:1') }), req.body);
  await customerAccess(a, body.customerId);
  const d = await db();
  const v = await d.videoProject.create({ data: { customerId: body.customerId, title: 'Untitled video', aspect: body.aspect, status: 'SCRIPTING', createdById: a.id } });
  if (body.contentId) {
    const c = await d.contentItem.findFirst({ where: { id: body.contentId, customerId: body.customerId } });
    if (c) await d.contentItem.update({ where: { id: c.id }, data: { videoId: v.id } });
  }
  await enqueue({ type: 'video.script', customerId: body.customerId, payload: { videoId: v.id, objective: body.objective, seconds: body.seconds }, dedupeKey: `video.script:${v.id}`, maxAttempts: 2 });
  res.status(202).json({ video: json(v) });
}));

router.get('/', route(async (req, res) => {
  const a = actorOf(req);
  const customerId = String(req.query.customerId || '');
  await customerAccess(a, customerId);
  const d = await db();
  const vids = await d.videoProject.findMany({ where: { customerId }, orderBy: { updatedAt: 'desc' }, take: 40 });
  res.json({ videos: vids.map(json) });
}));

router.get('/:id', route(async (req, res) => {
  const a = actorOf(req);
  const d = await db();
  res.json({ video: json(await owned(a, await d.videoProject.findUnique({ where: { id: req.params.id } }))) });
}));

router.put('/:id', route(async (req, res) => {
  const a = actorOf(req);
  const body = parse(z.object({
    title: z.string().max(120).optional(), script: z.string().max(3000).optional(), subtitles: z.boolean().optional(), logoOutro: z.boolean().optional(), aspect: z.enum(['1:1', '4:5', '9:16', '16:9']).optional(),
    scenes: z.array(z.object({ text: z.string().max(160), visual: z.string().max(400).optional(), durationSec: z.number().min(2).max(12), assetId: z.string().nullable().optional() })).min(1).max(10).optional(),
  }), req.body);
  const d = await db();
  const v = await owned(a, await d.videoProject.findUnique({ where: { id: req.params.id } }));
  if (['QUEUED', 'RENDERING'].includes(v.status)) throw error.conflict('Wait for the current render to finish.');
  const ids = (body.scenes ?? []).map((s) => s.assetId).filter(Boolean) as string[];
  if (ids.length && (await d.asset.count({ where: { id: { in: ids }, customerId: v.customerId } })) !== new Set(ids).size) throw error.badRequest('Scene image not found in this workspace');
  const u = await d.videoProject.update({ where: { id: v.id }, data: { ...body, scenes: body.scenes as any, status: v.status === 'SCRIPTING' ? v.status : 'DRAFT' } });
  res.json({ video: json(u) });
}));

router.post('/:id/render', route(async (req, res) => {
  const a = actorOf(req);
  const d = await db();
  const v = await owned(a, await d.videoProject.findUnique({ where: { id: req.params.id } }));
  if (!(v.scenes as any[]).length) throw error.badRequest('Add at least one scene.');
  const r = await d.videoProject.updateMany({ where: { id: v.id, status: { in: ['DRAFT', 'READY', 'FAILED'] } }, data: { status: 'QUEUED', error: null } });
  if (!r.count) throw error.conflict('This video is already rendering.');
  await enqueue({ type: 'video.render', customerId: v.customerId, payload: { videoId: v.id, version: v.updatedAt.getTime() }, dedupeKey: `video.render:${v.id}:${v.updatedAt.getTime()}`, maxAttempts: 2 });
  res.status(202).json({ ok: true });
}));

export default router;
