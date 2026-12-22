/**
 * Authentication and authorization.
 *
 *  - Sign-in issues an appkit login token (JWT) that carries a session id; it lives only in an
 *    httpOnly, SameSite=Lax cookie. The sessions table stores sha256(token), so a token can be
 *    revoked (sign-out, password change, deactivation) even before it expires.
 *  - Chain on every protected route: auth.requireLoginToken() → loadSession → requireRole(...).
 *  - Tenant isolation: every customer-scoped route resolves the customer through `customerAccess`,
 *    which binds CUSTOMER users to their own workspace and EMPLOYEE users to assigned customers.
 */
import type { Request, Response, NextFunction, RequestHandler } from 'express';
import { authClass } from '@voilajsx/appkit/auth';
import type { Role } from '@prisma/client';
import { db, error, sha256, hmac } from './core.js';
import { env } from './env.js';

export const auth = authClass.get();
export const SESSION_COOKIE = 'vm_session';
const SESSION_HOURS = 12;

export interface Actor {
  id: string;
  role: Role;
  name: string;
  email: string;
  customerId: string | null;
  sessionId: string;
}

const ROLE_LEVEL: Record<Role, { role: string; level: string }> = {
  SUPER_ADMIN: { role: 'admin', level: 'system' },
  EMPLOYEE: { role: 'moderator', level: 'manage' },
  CUSTOMER: { role: 'user', level: 'basic' },
};

export async function startSession(req: Request, res: Response, user: { id: string; role: Role }) {
  const d = await db();
  const expiresAt = new Date(Date.now() + SESSION_HOURS * 3600_000);
  const session = await d.session.create({
    data: { userId: user.id, tokenHash: 'pending:' + sha256(String(Math.random()) + Date.now()), expiresAt, ipHash: hmac(String(req.ip || '')), userAgent: String(req.get('user-agent') || '').slice(0, 200) },
  });
  const token = auth.generateLoginToken({ userId: user.id, ...ROLE_LEVEL[user.role], sid: session.id } as any, `${SESSION_HOURS}h`);
  await d.session.update({ where: { id: session.id }, data: { tokenHash: sha256(token) } });
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.isProd,
    maxAge: SESSION_HOURS * 3600_000,
    path: '/',
  });
  return session;
}

export async function endSession(req: Request, res: Response) {
  const token = req.cookies?.[SESSION_COOKIE];
  if (token) {
    const d = await db();
    await d.session.updateMany({ where: { tokenHash: sha256(token), revokedAt: null }, data: { revokedAt: new Date() } });
  }
  res.clearCookie(SESSION_COOKIE, { path: '/' });
}

export async function revokeAllSessions(userId: string) {
  const d = await db();
  await d.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
}

const tokenFromCookie = (req: Request) => (req.cookies?.[SESSION_COOKIE] as string) || null;

/** appkit token check, then the database session check (revocation, expiry, active user). */
async function loadSession(req: Request, _res: Response, next: NextFunction) {
  try {
    const token = tokenFromCookie(req)!;
    const payload: any = (req as any).user;
    const d = await db();
    const session = await d.session.findUnique({ where: { tokenHash: sha256(token) }, include: { user: true } });
    if (!session || session.id !== payload?.sid || session.revokedAt || session.expiresAt < new Date() || !session.user.isActive) {
      throw error.unauthorized('Your session has ended. Please sign in again.');
    }
    if (Date.now() - session.lastSeenAt.getTime() > 5 * 60_000) {
      await d.session.update({ where: { id: session.id }, data: { lastSeenAt: new Date() } });
    }
    const u = session.user;
    (req as any).actor = { id: u.id, role: u.role, name: u.name, email: u.email, customerId: u.customerId, sessionId: session.id } satisfies Actor;
    next();
  } catch (e) {
    next(e);
  }
}

export const requireAuth: RequestHandler[] = [
  auth.requireLoginToken({ getToken: tokenFromCookie } as any),
  loadSession as RequestHandler,
];

export function requireRole(...roles: Role[]): RequestHandler {
  return (req, _res, next) => {
    const a = actorOf(req);
    if (!roles.includes(a.role)) return next(error.forbidden('You do not have access to this action.'));
    next();
  };
}

export const staffOnly = requireRole('SUPER_ADMIN', 'EMPLOYEE');
export const adminOnly = requireRole('SUPER_ADMIN');

export function actorOf(req: Request): Actor {
  const a = (req as any).actor as Actor | undefined;
  if (!a) throw error.unauthorized('Sign in required');
  return a;
}

/** Customer ids this actor may see, or 'ALL' for the Super Admin. */
export async function visibleCustomerIds(a: Actor): Promise<string[] | 'ALL'> {
  if (a.role === 'SUPER_ADMIN') return 'ALL';
  if (a.role === 'CUSTOMER') return a.customerId ? [a.customerId] : [];
  const d = await db();
  const rows = await d.customerAssignment.findMany({ where: { userId: a.id }, select: { customerId: true } });
  return rows.map((r) => r.customerId);
}

/** Prisma `where` fragment restricting a tenant table to what the actor may see. */
export async function scopeWhere(a: Actor, customerId?: string | null): Promise<{ customerId: any }> {
  if (customerId) {
    await customerAccess(a, customerId);
    return { customerId };
  }
  const ids = await visibleCustomerIds(a);
  return ids === 'ALL' ? { customerId: { not: '' } } : { customerId: { in: ids } };
}

/**
 * Throws 404 (not 403) when the actor may not access this customer, so ids of other
 * workspaces cannot be probed.
 */
export async function customerAccess(a: Actor, customerId: string | undefined | null) {
  if (!customerId) throw error.badRequest('customerId is required');
  if (a.role === 'SUPER_ADMIN') return;
  if (a.role === 'CUSTOMER') {
    if (a.customerId !== customerId) throw error.notFound('Not found');
    return;
  }
  const d = await db();
  const ok = await d.customerAssignment.findUnique({ where: { customerId_userId: { customerId, userId: a.id } } });
  if (!ok) throw error.notFound('Not found');
}

/** Loads a tenant-owned row and verifies the actor may access its customer. */
export async function owned<T extends { customerId: string }>(a: Actor, row: T | null): Promise<T> {
  if (!row) throw error.notFound('Not found');
  await customerAccess(a, row.customerId);
  return row;
}

/** CSRF defence for cookie auth: mutating /api requests must carry our header and a matching Origin. */
export function csrfGuard(exempt: (req: Request) => boolean): RequestHandler {
  const allowed = new Set([env.appBaseUrl, env.publicApiUrl, 'http://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost:3000']);
  return (req, _res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || exempt(req)) return next();
    const origin = req.get('origin');
    if (origin && !allowed.has(origin)) return next(error.forbidden('Cross-site request blocked'));
    if (req.get('x-vm-request') !== '1') return next(error.forbidden('Missing request header'));
    next();
  };
}
