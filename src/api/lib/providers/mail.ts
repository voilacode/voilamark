/**
 * Customer mailboxes: SMTP sending (nodemailer) and IMAP reading (imapflow + mailparser).
 * Credentials are stored encrypted in connections.secretEnc and only decrypted here, server-side.
 * In test mode an in-memory mailbox stands in for both, so tests never contact a mail server.
 */
import nodemailer from 'nodemailer';
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import { env } from '../env.js';

export interface SmtpSettings { host: string; port: number; secure: boolean; user: string; password: string; fromName?: string; fromEmail: string; replyTo?: string }
export interface ImapSettings { host: string; port: number; secure: boolean; user: string; password: string; mailbox?: string }

export interface SendInput { from: string; to: string; subject: string; text: string; html?: string; messageId: string; inReplyTo?: string | null; references?: string[]; headers?: Record<string, string> }
export interface SendResult { messageId: string; accepted: string[]; rejected: string[]; response: string }

export interface InboundMessage { uid: number; messageId: string | null; inReplyTo: string | null; references: string[]; from: string; fromName: string | null; to: string; subject: string; text: string; date: Date; isBounce: boolean; bouncedRecipient: string | null; autoSubmitted: boolean }

/* ---------- test-mode mailbox ---------- */
export const mailMock = {
  sent: [] as SendInput[],
  inbox: [] as InboundMessage[],
  failSmtp: null as null | 'auth' | 'timeout' | 'reject',
  reset() { this.sent = []; this.inbox = []; this.failSmtp = null; },
};
const mock = () => env.providerMode === 'mock';

export async function testSmtp(s: SmtpSettings): Promise<void> {
  if (mock()) { if (s.host.includes('fail')) throw new Error('Authentication failed (535)'); return; }
  const t = nodemailer.createTransport({ host: s.host, port: s.port, secure: s.secure, auth: { user: s.user, pass: s.password }, connectionTimeout: 15_000, greetingTimeout: 10_000 });
  try { await t.verify(); } finally { t.close(); }
}

export async function sendMail(s: SmtpSettings, m: SendInput): Promise<SendResult> {
  if (mock()) {
    const f = mailMock.failSmtp; mailMock.failSmtp = null;
    if (f === 'auth') throw Object.assign(new Error('Invalid login: 535 Authentication failed'), { code: 'EAUTH', responseCode: 535 });
    if (f === 'timeout') throw Object.assign(new Error('Connection timeout'), { code: 'ETIMEDOUT' });
    if (f === 'reject') return { messageId: m.messageId, accepted: [], rejected: [m.to], response: '550 Mailbox unavailable' };
    mailMock.sent.push(m);
    return { messageId: m.messageId, accepted: [m.to], rejected: [], response: '250 OK queued (test mode)' };
  }
  const t = nodemailer.createTransport({ host: s.host, port: s.port, secure: s.secure, auth: { user: s.user, pass: s.password }, connectionTimeout: 20_000, socketTimeout: 60_000 });
  try {
    const info = await t.sendMail({
      from: s.fromName ? { name: s.fromName, address: s.fromEmail } : s.fromEmail,
      ...(s.replyTo ? { replyTo: s.replyTo } : {}),
      to: m.to, subject: m.subject, text: m.text, html: m.html, messageId: m.messageId,
      inReplyTo: m.inReplyTo || undefined, references: m.references?.length ? m.references : undefined, headers: m.headers,
    });
    return { messageId: info.messageId, accepted: (info.accepted || []).map(String), rejected: (info.rejected || []).map(String), response: String(info.response || '') };
  } finally {
    t.close();
  }
}

export async function testImap(s: ImapSettings): Promise<{ mailbox: string; exists: number }> {
  if (mock()) { if (s.host.includes('fail')) throw new Error('IMAP login failed'); return { mailbox: 'INBOX', exists: mailMock.inbox.length }; }
  const c = new ImapFlow({ host: s.host, port: s.port, secure: s.secure, auth: { user: s.user, pass: s.password }, logger: false, socketTimeout: 30_000 });
  await c.connect();
  try {
    const box = await c.mailboxOpen(s.mailbox || 'INBOX', { readOnly: true });
    return { mailbox: box.path, exists: box.exists };
  } finally {
    await c.logout().catch(() => {});
  }
}

/** Fetch messages with UID greater than `sinceUid` (read-only; nothing is marked or deleted). */
export async function fetchNewMessages(s: ImapSettings, sinceUid: number, limit = 100): Promise<{ messages: InboundMessage[]; uidValidity: string }> {
  if (mock()) return { messages: mailMock.inbox.filter((m) => m.uid > sinceUid).slice(0, limit), uidValidity: 'mock' };
  const c = new ImapFlow({ host: s.host, port: s.port, secure: s.secure, auth: { user: s.user, pass: s.password }, logger: false, socketTimeout: 60_000 });
  await c.connect();
  const out: InboundMessage[] = [];
  try {
    const box = await c.mailboxOpen(s.mailbox || 'INBOX', { readOnly: true });
    if (box.exists === 0) return { messages: [], uidValidity: String(box.uidValidity) };
    for await (const msg of c.fetch({ uid: `${sinceUid + 1}:*` }, { uid: true, source: true }, { uid: true })) {
      if (msg.uid <= sinceUid || !msg.source) continue;
      out.push(await parseRaw(msg.uid, msg.source));
      if (out.length >= limit) break;
    }
    return { messages: out, uidValidity: String(box.uidValidity) };
  } finally {
    await c.logout().catch(() => {});
  }
}

export async function parseRaw(uid: number, raw: Buffer): Promise<InboundMessage> {
  const p = await simpleParser(raw);
  const from = p.from?.value?.[0];
  const refs = Array.isArray(p.references) ? p.references : p.references ? [p.references] : [];
  const ctype = String(p.headers.get('content-type') && (p.headers.get('content-type') as any).value || '');
  const fromAddr = (from?.address || '').toLowerCase();
  const isBounce = /multipart\/report/i.test(ctype) || /^(mailer-daemon|postmaster)@/i.test(fromAddr) || /delivery status notification|undeliverable|returned mail|delivery failure/i.test(p.subject || '');
  const bounced = isBounce ? (String(p.text || '').match(/(?:Final-Recipient: rfc822;|Original-Recipient: rfc822;|to\s)\s*<?([^\s<>;]+@[^\s<>;]+)>?/i)?.[1]?.toLowerCase() ?? null) : null;
  const auto = String(p.headers.get('auto-submitted') || '').toLowerCase();
  return {
    uid,
    messageId: p.messageId || null,
    inReplyTo: (p.inReplyTo as string) || null,
    references: refs,
    from: fromAddr,
    fromName: from?.name || null,
    to: (Array.isArray(p.to) ? p.to[0] : p.to)?.value?.[0]?.address?.toLowerCase() || '',
    subject: p.subject || '(no subject)',
    text: stripQuoted(String(p.text || '')).slice(0, 20_000),
    date: p.date || new Date(),
    isBounce,
    bouncedRecipient: bounced,
    autoSubmitted: !!auto && auto !== 'no',
  };
}

/** Keep the new part of a reply; drop the quoted original below "On … wrote:" or "> " lines. */
export function stripQuoted(t: string) {
  const lines = t.replace(/\r/g, '').split('\n');
  const cut = lines.findIndex((l) => /^On .+wrote:$/.test(l.trim()) || /^-{2,}\s*Original Message/i.test(l.trim()) || /^From: .+/.test(l.trim()) && lines.indexOf(l) > 2);
  const kept = (cut > 0 ? lines.slice(0, cut) : lines).filter((l) => !l.startsWith('>'));
  return kept.join('\n').trim();
}
