/**
 * Sign-in, sign-out, current user, password change and reset.
 */
import express from 'express';
import { z } from 'zod';
import { db, parse, route, error, security, audit, sha256, randomToken } from '../../lib/core.js';
import { auth, startSession, endSession, requireAuth, actorOf, revokeAllSessions } from '../../lib/auth.js';
import { enqueue } from '../../lib/queue.js';
import { env } from '../../lib/env.js';

const router = express.Router();
const loginLimiter = env.isTest ? (_r: any, _s: any, n: any) => n() : security.requests(10, 15 * 60_000, { keyGenerator: (req: any) => `login:${req.ip}`, message: 'Too many sign-in attempts. Please wait a few minutes.' });

export const passwordSchema = z.string().min(10, 'Use at least 10 characters').max(200);
const GENERIC = 'Email or password is incorrect.';

router.post('/login', loginLimiter, route(async (req, res) => {
  const { email, password } = parse(z.object({ email: z.string().email().max(200), password: z.string().min(1).max(200) }), req.body);
  const d = await db();
  const user = await d.user.findUnique({ where: { email: email.toLowerCase() } });
  if (!user || !user.isActive) {
    await auth.comparePassword(password, '$2b$10$C6UzMDM.H6dfI/f/IKcEeO5NVlS/ZHCNH2Y8rVJxYDu0oOn4YH9N6').catch(() => false); // equalise timing
    throw error.unauthorized(GENERIC);
  }
  if (user.lockedUntil && user.lockedUntil > new Date()) throw error.unauthorized('This account is temporarily locked after repeated failed attempts. Try again in 15 minutes.');
  const ok = await auth.comparePassword(password, user.passwordHash);
  if (!ok) {
    const failed = user.failedLogins + 1;
    await d.user.update({ where: { id: user.id }, data: { failedLogins: failed >= 8 ? 0 : failed, lockedUntil: failed >= 8 ? new Date(Date.now() + 15 * 60_000) : null } });
    throw error.unauthorized(GENERIC);
  }
  await d.user.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() } });
  await startSession(req, res, user);
  (req as any).actor = { id: user.id, role: user.role };
  await audit(req, 'auth.login', { customerId: user.customerId, entityType: 'user', entityId: user.id });
  res.json({ user: publicUser(user) });
}));

router.post('/logout', route(async (req, res) => {
  await endSession(req, res);
  res.json({ ok: true });
}));

router.get('/me', ...requireAuth, route(async (req, res) => {
  const a = actorOf(req);
  const d = await db();
  const user = await d.user.findUniqueOrThrow({ where: { id: a.id }, include: { customer: { select: { id: true, name: true, slug: true, status: true } } } });
  const unread = await d.notification.count({ where: { userId: a.id, readAt: null } });
  res.json({ user: publicUser(user), customer: user.customer, unreadNotifications: unread });
}));

router.patch('/me', ...requireAuth, route(async (req, res) => {
  const a = actorOf(req);
  const body = parse(z.object({ name: z.string().min(1).max(120).optional(), phone: z.string().max(40).optional() }), req.body);
  const d = await db();
  const user = await d.user.update({ where: { id: a.id }, data: body });
  res.json({ user: publicUser(user) });
}));

router.post('/password', ...requireAuth, route(async (req, res) => {
  const a = actorOf(req);
  const { current, next } = parse(z.object({ current: z.string().min(1), next: passwordSchema }), req.body);
  const d = await db();
  const user = await d.user.findUniqueOrThrow({ where: { id: a.id } });
  if (!(await auth.comparePassword(current, user.passwordHash))) throw error.badRequest('Your current password is incorrect.');
  await d.user.update({ where: { id: a.id }, data: { passwordHash: await auth.hashPassword(next), passwordChangedAt: new Date() } });
  await revokeAllSessions(a.id);
  await startSession(req, res, user);
  await audit(req, 'auth.password_changed', { entityType: 'user', entityId: a.id });
  res.json({ ok: true });
}));

router.post('/forgot', loginLimiter, route(async (req, res) => {
  const { email } = parse(z.object({ email: z.string().email().max(200) }), req.body);
  const d = await db();
  const user = await d.user.findUnique({ where: { email: email.toLowerCase() } });
  if (user && user.isActive) {
    const token = randomToken();
    await d.passwordResetToken.create({ data: { userId: user.id, tokenHash: sha256(token), expiresAt: new Date(Date.now() + 30 * 60_000) } });
    await enqueue({ type: 'notify.email', payload: { userId: user.id, title: 'Reset your VoilaMark password', body: 'Use the link below within 30 minutes to choose a new password. If you did not ask for this, ignore this email.', link: `/login?reset=${token}`, direct: true } });
  }
  res.json({ ok: true, message: 'If that email belongs to an account, a reset link has been sent.' });
}));

router.post('/reset', loginLimiter, route(async (req, res) => {
  const { token, password } = parse(z.object({ token: z.string().min(20).max(200), password: passwordSchema }), req.body);
  const d = await db();
  const row = await d.passwordResetToken.findUnique({ where: { tokenHash: sha256(token) } });
  if (!row || row.usedAt || row.expiresAt < new Date()) throw error.badRequest('This reset link is invalid or has expired.');
  await d.$transaction([
    d.passwordResetToken.update({ where: { id: row.id }, data: { usedAt: new Date() } }),
    d.user.update({ where: { id: row.userId }, data: { passwordHash: await auth.hashPassword(password), passwordChangedAt: new Date(), failedLogins: 0, lockedUntil: null } }),
  ]);
  await revokeAllSessions(row.userId);
  res.json({ ok: true });
}));

export function publicUser(u: { id: string; email: string; name: string; role: string; customerId: string | null; phone?: string | null }) {
  return { id: u.id, email: u.email, name: u.name, role: u.role, customerId: u.customerId, phone: u.phone ?? null };
}

export default router;
