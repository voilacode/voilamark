/**
 * Shared backend primitives: database handle, hashing, encryption, validation, errors, audit.
 */
import crypto from 'node:crypto';
import type { Request, Response, NextFunction, RequestHandler } from 'express';
import type { PrismaClient } from '@prisma/client';
import { databaseClass } from '@voilajsx/appkit/database';
import { errorClass } from '@voilajsx/appkit/error';
import { securityClass } from '@voilajsx/appkit/security';
import { loggerClass } from '@voilajsx/appkit/logger';
import { z, type ZodTypeAny } from 'zod';
import { env } from './env.js';

export const error = errorClass.get();
export const security = securityClass.get();
export const log = (component: string) => loggerClass.get(component);

let client: PrismaClient | null = null;
/** The Prisma client, obtained through appkit's database module (single-database mode). */
export async function db(): Promise<PrismaClient> {
  if (!client) client = (await databaseClass.get()) as unknown as PrismaClient;
  return client;
}

export const sha256 = (s: string | Buffer) => crypto.createHash('sha256').update(s).digest('hex');
/** Keyed hash for values we must compare but never store in clear (IPs, tokens in URLs). */
export const hmac = (s: string) => crypto.createHmac('sha256', env.hashSecret).update(s).digest('hex');
export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');
export const timingSafeEqual = (a: string, b: string) => {
  const x = Buffer.from(a); const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

/** AES-256-GCM with associated data so a ciphertext cannot be moved to another customer or purpose. */
export function encryptSecret(plain: object, aad: string): string {
  return security.encrypt(JSON.stringify(plain), undefined, Buffer.from(aad) as any);
}
export function decryptSecret<T = any>(enc: string, aad: string): T {
  return JSON.parse(security.decrypt(enc, undefined, Buffer.from(aad) as any));
}

export const ipHash = (req: Request) => hmac(String(req.ip || ''));

/** Parse and validate input; throws a 400 with the first readable problem. */
export function parse<S extends ZodTypeAny>(schema: S, data: unknown): z.infer<S> {
  const r = schema.safeParse(data);
  if (!r.success) {
    const i = r.error.issues[0];
    const where = i.path.length ? `${i.path.join('.')}: ` : '';
    throw error.badRequest(`${where}${i.message}`);
  }
  return r.data;
}

/** appkit asyncRoute with Express types: thrown errors reach the error middleware. */
export const route = (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
  error.asyncRoute(fn as any) as unknown as RequestHandler;

export async function audit(req: Request | null, action: string, opts: { customerId?: string | null; entityType?: string; entityId?: string; meta?: any } = {}) {
  const d = await db();
  const actor: any = req ? (req as any).actor : null;
  await d.auditLog.create({
    data: {
      action,
      actorId: actor?.id ?? null,
      actorRole: actor?.role ?? null,
      customerId: opts.customerId ?? null,
      entityType: opts.entityType,
      entityId: opts.entityId,
      meta: opts.meta ?? {},
      ipHash: req ? ipHash(req) : null,
    },
  });
}

/** Month window [start, end) in UTC for usage limits. */
export function monthWindow(d = new Date()) {
  const start = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
  const end = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
  return { start, end };
}

export const slugify = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'item';

export const isEmail = (s: string) => /^[^\s@<>()",;:]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(s);
