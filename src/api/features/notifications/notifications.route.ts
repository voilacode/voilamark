import express from 'express';
import { db, route } from '../../lib/core.js';
import { requireAuth, actorOf } from '../../lib/auth.js';

const router = express.Router();
router.use(...requireAuth);

router.get('/', route(async (req, res) => {
  const a = actorOf(req);
  const d = await db();
  const items = await d.notification.findMany({ where: { userId: a.id }, orderBy: { createdAt: 'desc' }, take: 40 });
  res.json({ notifications: items, unread: items.filter((n) => !n.readAt).length });
}));

router.post('/read', route(async (req, res) => {
  const a = actorOf(req);
  const d = await db();
  await d.notification.updateMany({ where: { userId: a.id, readAt: null }, data: { readAt: new Date() } });
  res.json({ ok: true });
}));

export default router;
