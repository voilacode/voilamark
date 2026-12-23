/**
 * Outgoing email: one agency mail server (SMTP) shared by every customer, and a per-customer
 * sender identity (from address, from name, reply-to). A customer's emails are sent through the
 * agency server with that customer's address in From, so replies go to the customer.
 *
 * Most relays (Resend, Mailgun, SES) only send From domains verified on them. When a customer's
 * address is on a domain that is not verified, the email goes out From the agency's default
 * address with the customer's name, and Reply-To the customer, so replies still reach them.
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

export interface MailServer { host: string; port: number; secure: boolean; user: string; fromEmail?: string; domains?: string[] }
type ServerWithPassword = Omit<SmtpSettings, 'fromEmail' | 'fromName'> & { defaultFrom?: string; domains: string[] };

const domainOf = (e?: string | null) => String(e || '').split('@')[1]?.toLowerCase() || '';
/** "Name <a@b.c>" or "a@b.c" → a@b.c */
const addressOf = (v: string) => (v.match(/<([^>]+)>/)?.[1] ?? v).trim().toLowerCase();
export interface Sender { fromEmail: string; fromName?: string; replyTo?: string }

/** The agency server's public settings (never the password) and where they come from. */
export async function mailServerInfo(): Promise<(MailServer & { source: 'settings' | 'environment'; checkedAt?: string | null; lastError?: string | null }) | null> {
  const d = await db();
  const row = await d.appSetting.findUnique({ where: { key: KEY } });
  const v = row?.value as any;
  if (v?.host) return { host: v.host, port: v.port, secure: v.secure, user: v.user, fromEmail: v.fromEmail ?? undefined, domains: v.domains ?? [], source: 'settings', checkedAt: v.checkedAt ?? null, lastError: v.lastError ?? null };
  const u = envServer();
  return u ? { host: u.host, port: u.port, secure: u.secure, user: u.user, fromEmail: u.defaultFrom, domains: u.domains, source: 'environment' } : null;
}

/** Full agency SMTP settings including the password, for sending. Server-side only. */
export async function mailServer(): Promise<ServerWithPassword | null> {
  const d = await db();
  const row = await d.appSetting.findUnique({ where: { key: KEY } });
  const v = row?.value as any;
  if (v?.host && v.enc) return { host: v.host, port: v.port, secure: v.secure, user: v.user, password: decryptSecret<{ password: string }>(v.enc, AAD).password, defaultFrom: v.fromEmail || undefined, domains: v.domains?.length ? v.domains : v.fromEmail ? [domainOf(v.fromEmail)] : [] };
  return envServer();
}

export async function saveMailServer(s: MailServer & { password?: string }, status: { checkedAt: string; lastError: string | null }) {
  const d = await db();
  const prev = (await d.appSetting.findUnique({ where: { key: KEY } }))?.value as any;
  const password = s.password || (prev?.enc ? decryptSecret<{ password: string }>(prev.enc, AAD).password : '');
  if (!password) throw Object.assign(new Error('Enter the mail server password'), { statusCode: 400 });
  const fromEmail = s.fromEmail ? addressOf(s.fromEmail) : undefined;
  const domains = (s.domains?.length ? s.domains : fromEmail ? [domainOf(fromEmail)] : []).map((x) => x.trim().toLowerCase().replace(/^@/, '')).filter(Boolean);
  const value = { host: s.host, port: s.port, secure: s.secure, user: s.user, fromEmail, domains, enc: encryptSecret({ password }, AAD), ...status };
  await d.appSetting.upsert({ where: { key: KEY }, create: { key: KEY, value }, update: { value } });
}

export async function markMailServer(status: { checkedAt: string; lastError: string | null }) {
  const d = await db();
  const row = await d.appSetting.findUnique({ where: { key: KEY } });
  if (row) await d.appSetting.update({ where: { key: KEY }, data: { value: { ...(row.value as any), ...status } } });
}

function envServer(): ServerWithPassword | null {
  if (!env.systemSmtpUrl) return null;
  try {
    const u = new URL(env.systemSmtpUrl);
    const secure = u.protocol === 'smtps:';
    const defaultFrom = env.systemMailFrom ? addressOf(env.systemMailFrom) : undefined;
    return { host: u.hostname, port: Number(u.port) || (secure ? 465 : 587), secure, user: decodeURIComponent(u.username), password: decodeURIComponent(u.password), defaultFrom, domains: defaultFrom ? [domainOf(defaultFrom)] : [] };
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
  const { defaultFrom, domains, ...smtp } = server;
  // The customer's domain is not verified on the relay: send from the agency address in the
  // customer's name, and route replies to the customer.
  if (defaultFrom && domains.length && !domains.includes(domainOf(fromEmail))) {
    return { smtp: { ...smtp, fromEmail: defaultFrom, fromName: m.fromName || undefined, replyTo: m.replyTo || fromEmail }, fromEmail: defaultFrom };
  }
  return { smtp: { ...smtp, fromEmail, fromName: m.fromName, replyTo: m.replyTo }, fromEmail };
}

/** How a customer's emails will appear, for the UI. */
export async function sendingAs(customerId: string): Promise<{ from: string; replyTo: string | null; viaAgency: boolean } | null> {
  try {
    const d = await db();
    const conn = await d.connection.findUnique({ where: { customerId_kind: { customerId, kind: 'SMTP' } } });
    const { smtp, fromEmail } = await senderFor(customerId);
    return { from: smtp.fromName ? `${smtp.fromName} <${fromEmail}>` : fromEmail, replyTo: smtp.replyTo ?? null, viaAgency: fromEmail !== String((conn?.meta as any)?.fromEmail ?? '') };
  } catch { return null; }
}

/** True when the customer can send: a sender address and a working route to a mail server. */
export async function canSend(customerId: string): Promise<boolean> {
  try { await senderFor(customerId); return true; } catch { return false; }
}
