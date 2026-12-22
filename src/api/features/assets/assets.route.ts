/**
 * Brand assets and media library. Files stream through here after a tenant check.
 */
import express from 'express';
import multer from 'multer';
import { z } from 'zod';
import { db, parse, route, error, audit } from '../../lib/core.js';
import { requireAuth, staffOnly, actorOf, customerAccess, owned } from '../../lib/auth.js';
import { saveImageUpload, saveAsset, readAsset, assetUrl } from '../../lib/assets.js';
import { probeVideo, videoThumbnail } from '../../lib/video.js';

const router = express.Router();
router.use(...requireAuth);

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024, files: 1 } });

export const assetJson = (x: any) => ({ id: x.id, kind: x.kind, name: x.name, mime: x.mime, width: x.width, height: x.height, bytes: x.bytes, source: x.source, meta: x.meta, createdAt: x.createdAt, url: assetUrl(x.id) });

router.get('/', route(async (req, res) => {
  const a = actorOf(req);
  const customerId = String(req.query.customerId || a.customerId || '');
  await customerAccess(a, customerId);
  const d = await db();
  const kinds = req.query.kind ? String(req.query.kind).split(',') : undefined;
  const assets = await d.asset.findMany({ where: { customerId, deletedAt: null, ...(kinds ? { kind: { in: kinds as any } } : {}) }, orderBy: { createdAt: 'desc' }, take: 200 });
  res.json({ assets: assets.map(assetJson) });
}));

router.post('/', staffOnly, upload.single('file'), route(async (req, res) => {
  const a = actorOf(req);
  const { customerId, kind } = parse(z.object({ customerId: z.string().min(1), kind: z.enum(['LOGO', 'IMAGE', 'REFERENCE']) }), req.body);
  await customerAccess(a, customerId);
  if (!req.file) throw error.badRequest('Choose a file to upload');
  const asset = await saveImageUpload({ customerId, kind, name: req.file.originalname || 'upload', buffer: req.file.buffer, createdById: a.id });
  await audit(req, 'asset.uploaded', { customerId, entityType: 'asset', entityId: asset.id, meta: { kind } });
  res.status(201).json({ asset: assetJson(asset) });
}));

/** Your own media for a post: images (re-encoded by Sharp) or MP4/MOV video (checked by ffprobe, with a poster frame). */
const mediaUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 200 * 1024 * 1024, files: 1 } });
router.post('/media', staffOnly, mediaUpload.single('file'), route(async (req, res) => {
  const a = actorOf(req);
  const { customerId } = parse(z.object({ customerId: z.string().min(1) }), req.body);
  await customerAccess(a, customerId);
  const f = req.file;
  if (!f) throw error.badRequest('Choose a file to upload');
  const isVideo = /^video\//.test(f.mimetype) || /\.(mp4|mov|m4v)$/i.test(f.originalname);
  if (!isVideo) {
    const asset = await saveImageUpload({ customerId, kind: 'IMAGE', name: f.originalname || 'image', buffer: f.buffer, createdById: a.id, meta: { uploadedFor: 'post' } });
    await audit(req, 'asset.uploaded', { customerId, entityType: 'asset', entityId: asset.id, meta: { kind: 'IMAGE' } });
    return res.status(201).json({ asset: assetJson(asset) });
  }
  let info;
  try { info = await probeVideo(f.buffer); } catch (e: any) { throw error.badRequest(`Video not accepted: ${e.message}`); }
  const ext = /\.mov$/i.test(f.originalname) ? 'mov' : 'mp4';
  const video = await saveAsset({ customerId, kind: 'VIDEO', name: f.originalname || `video.${ext}`, buffer: f.buffer, mime: ext === 'mov' ? 'video/quicktime' : 'video/mp4', ext, width: info.width, height: info.height, source: 'UPLOAD', meta: { durationSec: Math.round(info.durationSec), uploadedFor: 'post' }, createdById: a.id });
  const thumb = await videoThumbnail(f.buffer).catch(() => null);
  const poster = thumb ? await saveAsset({ customerId, kind: 'RENDER', name: `${f.originalname} poster.jpg`, buffer: thumb, mime: 'image/jpeg', ext: 'jpg', source: 'RENDER', meta: { videoAssetId: video.id, poster: true }, createdById: a.id }) : null;
  await audit(req, 'asset.uploaded', { customerId, entityType: 'asset', entityId: video.id, meta: { kind: 'VIDEO', durationSec: Math.round(info.durationSec) } });
  res.status(201).json({ asset: assetJson(video), poster: poster ? assetJson(poster) : null });
}));

router.get('/:id/file', route(async (req, res) => {
  const a = actorOf(req);
  const d = await db();
  const asset = await owned(a, await d.asset.findFirst({ where: { id: req.params.id, deletedAt: null } }));
  const buf = await readAsset(asset.storageKey);
  res.setHeader('Content-Type', asset.mime);
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.query.download) res.setHeader('Content-Disposition', `attachment; filename="${asset.name.replace(/[^\w.-]+/g, '_')}"`);
  res.end(buf);
}));

router.delete('/:id', staffOnly, route(async (req, res) => {
  const a = actorOf(req);
  const d = await db();
  const asset = await owned(a, await d.asset.findUnique({ where: { id: req.params.id } }));
  await d.asset.update({ where: { id: asset.id }, data: { deletedAt: new Date() } });
  await audit(req, 'asset.deleted', { customerId: asset.customerId, entityType: 'asset', entityId: asset.id });
  res.json({ ok: true });
}));

export default router;
