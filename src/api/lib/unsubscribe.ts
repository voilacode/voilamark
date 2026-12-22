/**
 * Signed unsubscribe tokens (no database lookup needed to verify) and suppression handling.
 * Unsubscribing stops every active campaign sequence for that address in that workspace.
 */
import { db, hmac, timingSafeEqual } from './core.js';
import { env } from './env.js';

export function unsubscribeToken(customerId: string, email: string) {
  const payload = Buffer.from(`${customerId}|${email.toLowerCase()}`).toString('base64url');
  return `${payload}.${hmac(`unsub:${payload}`).slice(0, 32)}`;
}

export function verifyUnsubscribe(token: string): { customerId: string; email: string } | null {
  const [payload, sig] = String(token || '').split('.');
  if (!payload || !sig || !timingSafeEqual(sig, hmac(`unsub:${payload}`).slice(0, 32))) return null;
  const [customerId, email] = Buffer.from(payload, 'base64url').toString('utf8').split('|');
  return customerId && email ? { customerId, email } : null;
}

export const unsubscribeLinks = (customerId: string, email: string) => {
  const t = unsubscribeToken(customerId, email);
  return { page: `${env.appBaseUrl}/unsubscribe/${t}`, oneClick: `${env.publicApiUrl}/api/public/unsubscribe/${t}` };
};

export async function suppress(customerId: string, email: string, reason: string) {
  const d = await db();
  const e = email.toLowerCase();
  await d.suppression.upsert({ where: { customerId_email: { customerId, email: e } }, create: { customerId, email: e, reason }, update: {} });
  const status = reason === 'BOUNCE' ? 'BOUNCED' : 'UNSUBSCRIBED';
  await d.campaignRecipient.updateMany({ where: { customerId, email: e, status: { in: ['PENDING', 'ACTIVE'] } }, data: { status, nextSendAt: null } });
  await d.prospect.updateMany({ where: { customerId, email: e, status: { notIn: ['CONVERTED', 'INTERESTED'] } }, data: { status: 'SUPPRESSED' } });
}

export async function isSuppressed(customerId: string, email: string) {
  const d = await db();
  return !!(await d.suppression.findUnique({ where: { customerId_email: { customerId, email: email.toLowerCase() } } }));
}
