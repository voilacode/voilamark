/**
 * Outgoing email: one agency mail server (SMTP) shared by every customer, and a per-customer
 * sender identity (from address, from name, reply-to). A customer's emails are sent through the
 * agency server with that customer's address in From, so replies go to the customer.
 *
 * The agency server is set by a Super Admin in Settings → Integrations (password encrypted in
 * app_settings). If it has not been set there, SYSTEM_SMTP_URL from the environment is used.
 * Customers connected earlier with their own SMTP login keep working with that login.
 */
import { db, encryptSecret, decryptSecret } from './core.js';
import { env } from './env.js';
import type { SmtpSettings } from './providers/mail.js';

const KEY = 'mailServer';
const AAD = 'agency:SMTP';

export interface MailServer { host: string; port: number; secure: boolean; user: string }
export interface Sender { fromEmail: string; fromName?: string; replyTo?: string }

/** The agency server's public settings (never the password) and where they come from. */
export async function mailServerInfo(): Promise<(MailServer & { source: 'settings' | 'environment'; checkedAt?: string | null; lastError?: string | null }) | null> {
  const d = await db();
  const row = await d.appSetting.findUnique({ where: { key: KEY } });
  const v = row?.value as any;
  if (v?.host) return { host: v.host, port: v.port, secure: v.secure, user: v.user, source: 'settings', checkedAt: v.checkedAt ?? null, lastError: v.lastError ?? null };
  const u = envServer();
  return u ? { host: u.host, port: u.port, secure: u.secure, user: u.user, source: 'environment' } : null;
}

/** Full agency SMTP settings including the password, for sending. Server-side only. */
export async function mailServer(): Promise<Omit<SmtpSettings, 'fromEmail' | 'fromName'> | null> {
  const d = await db();
  const row = await d.appSetting.findUnique({ where: { key: KEY } });
  const v = row?.value as any;
  if (v?.host && v.enc) return { host: v.host, port: v.port, secure: v.secure, user: v.user, password: decryptSecret<{ password: string }>(v.enc, AAD).password };
  return envServer();
}

export async function saveMailServer(s: MailServer & { password?: string }, status: { checkedAt: string; lastError: string | null }) {
  const d = await db();
  const prev = (await d.appSetting.findUnique({ where: { key: KEY } }))?.value as any;
  const password = s.password || (prev?.enc ? decryptSecret<{ password: string }>(prev.enc, AAD).password : '');
  if (!password) throw Object.assign(new Error('Enter the mail server password'), { statusCode: 400 });
  const value = { host: s.host, port: s.port, secure: s.secure, user: s.user, enc: encryptSecret({ password }, AAD), ...status };
  await d.appSetting.upsert({ where: { key: KEY }, create: { key: KEY, value }, update: { value } });
}

export async function markMailServer(status: { checkedAt: string; lastError: string | null }) {
  const d = await db();
  const row = await d.appSetting.findUnique({ where: { key: KEY } });
  if (row) await d.appSetting.update({ where: { key: KEY }, data: { value: { ...(row.value as any), ...status } } });
}

function envServer(): Omit<SmtpSettings, 'fromEmail' | 'fromName'> | null {
  if (!env.systemSmtpUrl) return null;
  try {
    const u = new URL(env.systemSmtpUrl);
    const secure = u.protocol === 'smtps:';
    return { host: u.hostname, port: Number(u.port) || (secure ? 465 : 587), secure, user: decodeURIComponent(u.username), password: decodeURIComponent(u.password) };
  } catch { return null; }
}

export class SenderUnavailable extends Error { statusCode = 409; }

/**
 * Everything needed to send as a customer. Throws SenderUnavailable with a plain reason when the
 * customer has no sender address or the agency server is not set.
 */
export async function senderFor(customerId: string): Promise<{ smtp: SmtpSettings; fromEmail: string }> {
  const d = await db();
  const conn = await d.connection.findUnique({ where: { customerId_kind: { customerId, kind: 'SMTP' } } });
  const m = (conn?.meta ?? {}) as any;
  if (!conn || conn.status === 'DISCONNECTED' || !(m.fromEmail || conn.account)) throw new SenderUnavailable('This customer has no sender email yet. Add it under Connected accounts.');
  const fromEmail = String(m.fromEmail || conn.account);
  // Older connections that carry their own SMTP login keep using it.
  if (conn.secretEnc && m.host) {
    const own = decryptSecret<any>(conn.secretEnc, `${customerId}:SMTP`);
    return { smtp: { host: m.host, port: m.port, secure: m.secure, user: own.user ?? m.user, password: own.password, fromEmail, fromName: m.fromName, replyTo: m.replyTo }, fromEmail };
  }
  const server = await mailServer();
  if (!server) throw new SenderUnavailable('The agency mail server is not set up. A Super Admin can add it in Settings → Integrations.');
  return { smtp: { ...server, fromEmail, fromName: m.fromName, replyTo: m.replyTo }, fromEmail };
}

/** True when the customer can send: a sender address and a working route to a mail server. */
export async function canSend(customerId: string): Promise<boolean> {
  try { await senderFor(customerId); return true; } catch { return false; }
}
