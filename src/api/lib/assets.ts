/**
 * Asset storage. Files go to appkit storage (local disk in development; S3 or R2 in production
 * when configured) under a per-customer prefix. Files are never served statically: they are
 * streamed through an authorized route after a tenant check.
 *
 * Uploads are validated by content, not by file name: images are decoded and re-encoded with Sharp
 * (which strips metadata and rejects anything that is not a real image).
 */
import crypto from 'node:crypto';
import sharp from 'sharp';
import { storageClass } from '@voilajsx/appkit/storage';
import type { AssetKind } from '@prisma/client';
import { db, error, sha256, hmac, timingSafeEqual } from './core.js';
import { env } from './env.js';

const storage = storageClass.get();

const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_VIDEO_BYTES = 200 * 1024 * 1024;

export async function normalizeImage(buf: Buffer, opts: { maxSide?: number; keepAlpha?: boolean } = {}) {
  if (buf.length > MAX_IMAGE_BYTES) throw error.badRequest('Image is larger than 15 MB');
  let img;
  try {
    img = sharp(buf, { failOn: 'error', limitInputPixels: 80_000_000 }).rotate();
    const meta = await img.metadata();
    if (!meta.format || !['jpeg', 'png', 'webp', 'gif', 'avif', 'svg', 'heif', 'tiff'].includes(meta.format)) throw new Error('format');
  } catch {
    throw error.badRequest('This file is not a supported image');
  }
  const maxSide = opts.maxSide ?? 4096;
  const pipeline = img.resize({ width: maxSide, height: maxSide, fit: 'inside', withoutEnlargement: true });
  const meta = await sharp(buf).metadata();
  const alpha = opts.keepAlpha || meta.hasAlpha;
  const out = alpha ? await pipeline.png({ compressionLevel: 8 }).toBuffer({ resolveWithObject: true }) : await pipeline.jpeg({ quality: 90, mozjpeg: true }).toBuffer({ resolveWithObject: true });
  return { buffer: out.data, width: out.info.width, height: out.info.height, mime: alpha ? 'image/png' : 'image/jpeg', ext: alpha ? 'png' : 'jpg' };
}

export async function saveAsset(o: {
  customerId: string; kind: AssetKind; name: string; buffer: Buffer; mime: string; ext: string;
  width?: number; height?: number; source?: string; meta?: any; createdById?: string | null;
}) {
  if (o.mime.startsWith('video/') && o.buffer.length > MAX_VIDEO_BYTES) throw error.badRequest('Video is too large');
  const key = `c/${o.customerId}/${o.kind.toLowerCase()}/${crypto.randomUUID()}.${o.ext}`;
  await storage.put(key, o.buffer, { contentType: o.mime });
  const d = await db();
  return d.asset.create({
    data: {
      customerId: o.customerId, kind: o.kind, name: o.name.slice(0, 160), storageKey: key, mime: o.mime,
      bytes: o.buffer.length, width: o.width, height: o.height, sha256: sha256(o.buffer),
      source: o.source ?? 'UPLOAD', meta: o.meta ?? {}, createdById: o.createdById ?? null,
    },
  });
}

export async function saveImageUpload(o: { customerId: string; kind: AssetKind; name: string; buffer: Buffer; createdById?: string | null; meta?: any; source?: string }) {
  const n = await normalizeImage(o.buffer, { keepAlpha: o.kind === 'LOGO' });
  return saveAsset({ ...o, buffer: n.buffer, mime: n.mime, ext: n.ext, width: n.width, height: n.height });
}

export async function readAsset(storageKey: string): Promise<Buffer> {
  const b = await storage.get(storageKey);
  if (!b) throw error.notFound('File not found');
  return b as Buffer;
}

export async function deleteStored(storageKey: string) {
  try { await storage.delete(storageKey); } catch { /* already gone */ }
}

/** URL the web app uses to show an asset; the route checks the viewer's access. */
export const assetUrl = (id: string | null | undefined) => (id ? `/api/assets/${id}/file` : null);

/**
 * Time-limited public link to one asset, for platforms that fetch media themselves (Instagram).
 * Images are served as JPEG, which Instagram requires. Links expire; they are never listed anywhere.
 */
export function publicMediaUrl(assetId: string, ttlSeconds = 6 * 3600) {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const sig = hmac(`media:${assetId}:${exp}`).slice(0, 32);
  return `${env.appBaseUrl}/api/public/media/${assetId}.${exp}.${sig}`;
}

export function checkPublicMediaToken(token: string): string | null {
  const [id, exp, sig] = String(token || '').split('.');
  if (!id || !exp || !sig || Number(exp) < Date.now() / 1000) return null;
  return timingSafeEqual(sig, hmac(`media:${id}:${exp}`).slice(0, 32)) ? id : null;
}

/** True when Meta's servers could reach this app (not localhost or a private address). */
export function isPubliclyReachable() {
  try {
    const h = new URL(env.appBaseUrl).hostname;
    return !(h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.test') || /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1)/.test(h));
  } catch { return false; }
}
