/**
 * Notifications: always in-app; additionally by email when a system mailer (SYSTEM_SMTP_URL) is
 * configured. Email notifications are queued so a slow SMTP server never blocks a request.
 */
import { db } from './core.js';
import { enqueue } from './queue.js';

export async function notifyUsers(userIds: string[], n: { customerId?: string | null; kind: string; title: string; body?: string; link?: string; email?: boolean }) {
  const d = await db();
  const ids = [...new Set(userIds)].filter(Boolean);
  if (!ids.length) return;
  await d.notification.createMany({ data: ids.map((userId) => ({ userId, customerId: n.customerId ?? null, kind: n.kind, title: n.title, body: n.body, link: n.link })) });
  if (n.email) {
    for (const userId of ids) await enqueue({ type: 'notify.email', customerId: n.customerId ?? null, payload: { userId, title: n.title, body: n.body ?? '', link: n.link ?? '' } });
  }
}

/** Assigned employees (lead first) and the customer's own users. */
export async function customerAudience(customerId: string) {
  const d = await db();
  const [assignments, users] = await Promise.all([
    d.customerAssignment.findMany({ where: { customerId }, orderBy: { isLead: 'desc' } }),
    d.user.findMany({ where: { customerId, isActive: true, role: 'CUSTOMER' }, select: { id: true } }),
  ]);
  return { employees: assignments.map((a) => a.userId), leadEmployee: assignments.find((a) => a.isLead)?.userId ?? assignments[0]?.userId ?? null, customerUsers: users.map((u) => u.id) };
}
