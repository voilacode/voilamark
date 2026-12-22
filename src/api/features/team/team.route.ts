/**
 * Voilacode team administration (Super Admin only): employees and their customer assignments.
 */
import express from 'express';
import { z } from 'zod';
import { db, parse, route, error, audit } from '../../lib/core.js';
import { auth, requireAuth, adminOnly, staffOnly, actorOf, revokeAllSessions } from '../../lib/auth.js';
import { passwordSchema, publicUser } from '../auth/auth.route.js';

const router = express.Router();
router.use(...requireAuth);

/** Staff list (employees can read it to see who is assigned where). */
router.get('/', staffOnly, route(async (_req, res) => {
  const d = await db();
  const users = await d.user.findMany({
    where: { role: { in: ['SUPER_ADMIN', 'EMPLOYEE'] } },
    orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
    include: { assignments: { include: { customer: { select: { id: true, name: true } } } } },
  });
  res.json({
    users: users.map((u) => ({ ...publicUser(u), isActive: u.isActive, lastLoginAt: u.lastLoginAt, customers: u.assignments.map((a) => ({ ...a.customer, isLead: a.isLead })) })),
  });
}));

router.post('/', adminOnly, route(async (req, res) => {
  const body = parse(z.object({
    name: z.string().min(1).max(120),
    email: z.string().email().max(200),
    password: passwordSchema,
    role: z.enum(['EMPLOYEE', 'SUPER_ADMIN']).default('EMPLOYEE'),
    phone: z.string().max(40).optional(),
  }), req.body);
  const d = await db();
  const email = body.email.toLowerCase();
  if (await d.user.findUnique({ where: { email } })) throw error.conflict('A user with this email already exists.');
  const user = await d.user.create({ data: { name: body.name, email, phone: body.phone, role: body.role, passwordHash: await auth.hashPassword(body.password), passwordChangedAt: new Date() } });
  await audit(req, 'team.user_created', { entityType: 'user', entityId: user.id, meta: { role: body.role } });
  res.status(201).json({ user: publicUser(user) });
}));

router.patch('/:id', adminOnly, route(async (req, res) => {
  const body = parse(z.object({ name: z.string().min(1).max(120).optional(), phone: z.string().max(40).nullable().optional(), isActive: z.boolean().optional(), password: passwordSchema.optional() }), req.body);
  const a = actorOf(req);
  const d = await db();
  const target = await d.user.findUnique({ where: { id: req.params.id } });
  if (!target || target.role === 'CUSTOMER') throw error.notFound('Not found');
  if (target.id === a.id && body.isActive === false) throw error.badRequest('You cannot deactivate your own account.');
  const data: any = { name: body.name, phone: body.phone, isActive: body.isActive };
  if (body.password) { data.passwordHash = await auth.hashPassword(body.password); data.passwordChangedAt = new Date(); }
  const user = await d.user.update({ where: { id: target.id }, data });
  if (body.isActive === false || body.password) await revokeAllSessions(target.id);
  await audit(req, 'team.user_updated', { entityType: 'user', entityId: user.id, meta: { fields: Object.keys(body).filter((k) => k !== 'password'), passwordReset: !!body.password } });
  res.json({ user: publicUser(user) });
}));

export default router;
