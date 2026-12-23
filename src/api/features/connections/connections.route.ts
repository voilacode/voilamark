/**
 * Customer account connections: LinkedIn (official OAuth), SMTP and IMAP.
 * Secrets are encrypted with AES-256-GCM bound to the customer and connection type, never returned
 * to the browser, and only decrypted inside the API/worker when a job needs them.
 * Facebook and Instagram are shown as Coming Soon by the web app; there is no Meta integration.
 */
import express from 'express';
import { z } from 'zod';
import type { ConnectionKind } from '@prisma/client';
import { db, parse, route, error, audit, encryptSecret, decryptSecret, randomToken, sha256 } from '../../lib/core.js';
import { requireAuth, actorOf, customerAccess } from '../../lib/auth.js';
import { env } from '../../lib/env.js';
import * as li from '../../lib/providers/linkedin.js';
import { testSmtp, testImap, type ImapSettings } from '../../lib/providers/mail.js';
import { senderFor, mailServerInfo } from '../../lib/sender.js';

const router = express.Router();

const aad = (customerId: string, kind: ConnectionKind) => `${customerId}:${kind}`;

export async function loadSecret<T>(customerId: string, kind: ConnectionKind): Promise<{ conn: any; secret: T } | null> {
  const d = await db();
  const conn = await d.connection.findUnique({ where: { customerId_kind: { customerId, kind } } });
  if (!conn?.secretEnc) return null;
  return { conn, secret: decryptSecret<T>(conn.secretEnc, aad(customerId, kind)) };
}

export const connectionJson = (x: any) => ({ kind: x.kind, status: x.status, account: x.account, label: x.label, scopes: x.scopes, expiresAt: x.expiresAt, lastCheckedAt: x.lastCheckedAt, lastError: x.lastError, meta: { host: x.meta?.host, port: x.meta?.port, secure: x.meta?.secure, fromEmail: x.meta?.fromEmail, fromName: x.meta?.fromName, replyTo: x.meta?.replyTo, shared: x.meta?.shared, authors: x.meta?.authors, defaultAuthor: x.meta?.defaultAuthor, mailbox: x.meta?.mailbox, lastSyncAt: x.meta?.lastSyncAt } });

/* ---------- LinkedIn OAuth callback (no session needed: the single-use state binds it) ---------- */
router.get('/linkedin/callback', route(async (req, res) => {
  const d = await db();
  const state = String(req.query.state || '');
  const row = state ? await d.oAuthState.findUnique({ where: { stateHash: sha256(state) } }) : null;
  if (row) await d.oAuthState.delete({ where: { id: row.id } });
  const back = (customerId: string | null, q: string) => res.redirect(`${env.appBaseUrl}${customerId ? `/customers/${customerId}` : '/customers'}?tab=connections&${q}`);
  if (!row || row.expiresAt < new Date() || row.provider !== 'linkedin') return back(row?.customerId ?? null, 'linkedin=expired');
  if (req.query.error) return back(row.customerId, `linkedin=denied`);
  try {
    const tokens = await li.exchangeCode(String(req.query.code || ''));
    const me = await li.profile(tokens.accessToken);
    const orgs = await li.adminOrganizations(tokens.accessToken, tokens.scopes);
    const authors = [{ urn: me.personUrn, name: me.name, type: 'PERSON' }, ...orgs.map((o) => ({ urn: o.urn, name: o.name, type: 'ORGANIZATION' }))];
    await d.connection.upsert({
      where: { customerId_kind: { customerId: row.customerId, kind: 'LINKEDIN' } },
      create: { customerId: row.customerId, kind: 'LINKEDIN', status: 'CONNECTED', account: me.name, scopes: tokens.scopes, expiresAt: tokens.expiresAt, lastCheckedAt: new Date(), secretEnc: encryptSecret({ accessToken: tokens.accessToken, refreshToken: tokens.refreshToken }, aad(row.customerId, 'LINKEDIN')), meta: { authors, defaultAuthor: authors[0].urn, connectedBy: row.userId } },
      update: { status: 'CONNECTED', account: me.name, scopes: tokens.scopes, expiresAt: tokens.expiresAt, lastCheckedAt: new Date(), lastError: null, secretEnc: encryptSecret({ accessToken: tokens.accessToken, refreshToken: tokens.refreshToken }, aad(row.customerId, 'LINKEDIN')), meta: { authors, defaultAuthor: authors[0].urn, connectedBy: row.userId } },
    });
    (req as any).actor = { id: row.userId };
    await audit(req, 'connection.linkedin_connected', { customerId: row.customerId, entityType: 'connection', meta: { scopes: tokens.scopes, organizations: orgs.length } });
    return back(row.customerId, 'linkedin=connected');
  } catch (e: any) {
    await d.connection.upsert({
      where: { customerId_kind: { customerId: row.customerId, kind: 'LINKEDIN' } },
      create: { customerId: row.customerId, kind: 'LINKEDIN', status: 'ERROR', lastError: String(e.message).slice(0, 300) },
      update: { status: 'ERROR', lastError: String(e.message).slice(0, 300) },
    });
    return back(row.customerId, 'linkedin=error');
  }
}));

router.use(...requireAuth);

router.get('/', route(async (req, res) => {
  const a = actorOf(req);
  const customerId = String(req.query.customerId || a.customerId || '');
  await customerAccess(a, customerId);
  const d = await db();
  const rows = await d.connection.findMany({ where: { customerId } });
  res.json({
    connections: rows.map(connectionJson),
    linkedin: { configured: li.linkedinConfigured() || env.providerMode === 'mock', organizationScopes: li.orgScopesEnabled(), apiVersion: li.apiVersion() },
  });
}));

router.post('/linkedin/start', route(async (req, res) => {
  const a = actorOf(req);
  const { customerId } = parse(z.object({ customerId: z.string() }), req.body);
  await customerAccess(a, customerId);
  if (!li.linkedinConfigured() && env.providerMode !== 'mock') throw error.conflict('LinkedIn is not configured on this server. Add LINKEDIN_CLIENT_ID and LINKEDIN_CLIENT_SECRET from the LinkedIn developer app.');
  const state = randomToken(24);
  const d = await db();
  await d.oAuthState.create({ data: { stateHash: sha256(state), customerId, userId: a.id, provider: 'linkedin', expiresAt: new Date(Date.now() + 10 * 60_000) } });
  res.json({ url: li.authorizeUrl(state) });
}));

router.put('/linkedin/author', route(async (req, res) => {
  const a = actorOf(req);
  const { customerId, authorUrn } = parse(z.object({ customerId: z.string(), authorUrn: z.string() }), req.body);
  await customerAccess(a, customerId);
  const d = await db();
  const c = await d.connection.findUnique({ where: { customerId_kind: { customerId, kind: 'LINKEDIN' } } });
  const authors = (c?.meta as any)?.authors ?? [];
  if (!c || !authors.some((x: any) => x.urn === authorUrn)) throw error.badRequest('That author is not available on this connection');
  await d.connection.update({ where: { id: c.id }, data: { meta: { ...(c.meta as any), defaultAuthor: authorUrn } } });
  res.json({ ok: true });
}));

const smtpSchema = z.object({
  customerId: z.string(),
  fromEmail: z.string().trim().toLowerCase().email().max(200),
  fromName: z.string().trim().max(120).optional(),
  replyTo: z.union([z.string().trim().toLowerCase().email().max(200), z.literal('')]).optional(),
});
const imapSchema = z.object({
  customerId: z.string(),
  host: z.string().trim().min(3).max(200),
  port: z.number().int().min(1).max(65535),
  secure: z.boolean(),
  user: z.string().trim().min(1).max(200),
  password: z.string().max(500).optional(),
  mailbox: z.string().trim().max(120).optional(),
});

/**
 * Sending identity. Email goes out through the agency mail server (one for everyone); each
 * customer only has its own from address, from name and optional reply-to.
 */
router.put('/smtp', route(async (req, res) => {
  const a = actorOf(req);
  const body = parse(smtpSchema, req.body);
  await customerAccess(a, body.customerId);
  if (a.role === 'CUSTOMER') throw error.forbidden('Ask your Voilacode team to change the sender email.');
  const d = await db();
  const server = await mailServerInfo();
  const meta = { fromEmail: body.fromEmail, fromName: body.fromName || undefined, replyTo: body.replyTo || undefined, shared: true };
  const data = { status: (server ? 'CONNECTED' : 'ERROR') as 'CONNECTED' | 'ERROR', account: body.fromEmail, lastCheckedAt: new Date(), lastError: server ? null : 'The agency mail server is not set up yet (Settings → Integrations).', secretEnc: null, meta };
  const conn = await d.connection.upsert({ where: { customerId_kind: { customerId: body.customerId, kind: 'SMTP' } }, create: { customerId: body.customerId, kind: 'SMTP', ...data }, update: data });
  await audit(req, 'connection.sender_saved', { customerId: body.customerId, entityType: 'connection', entityId: conn.id, meta: { fromEmail: body.fromEmail } });
  res.json({ connection: connectionJson(conn) });
}));

/** Reply mailbox (IMAP): saved only after a successful live connection test. */
router.put('/:kind(imap)', route(async (req, res) => {
  const a = actorOf(req);
  const kind = req.params.kind.toUpperCase() as 'SMTP' | 'IMAP';
  const body: any = parse(imapSchema, req.body);
  await customerAccess(a, body.customerId);
  if (a.role === 'CUSTOMER') throw error.forbidden('Ask your Voilacode team to change mailbox settings.');
  const prev = await loadSecret<any>(body.customerId, kind);
  const password = body.password || prev?.secret?.password;
  if (!password) throw error.badRequest('Enter the mailbox password or app password');
  const settings = { ...body, password };
  try {
    await testImap(settings as ImapSettings);
  } catch (e: any) {
    throw error.badRequest(`Connection test failed: ${String(e.message).slice(0, 200)}`);
  }
  const d = await db();
  const { customerId, password: _p, ...meta } = settings;
  const data = { status: 'CONNECTED' as const, account: kind === 'SMTP' ? body.fromEmail : body.user, lastCheckedAt: new Date(), lastError: null, secretEnc: encryptSecret({ password, user: body.user }, aad(customerId, kind)), meta: { ...meta, ...(prev?.conn?.meta?.lastUid != null && prev.conn.meta.host === body.host && prev.conn.meta.user === body.user ? { lastUid: prev.conn.meta.lastUid, uidValidity: prev.conn.meta.uidValidity } : {}) } };
  const conn = await d.connection.upsert({ where: { customerId_kind: { customerId, kind } }, create: { customerId, kind, ...data }, update: data });
  await audit(req, `connection.${kind.toLowerCase()}_saved`, { customerId, entityType: 'connection', entityId: conn.id, meta: { host: body.host, user: body.user } });
  res.json({ connection: connectionJson(conn) });
}));

router.post('/:kind(smtp|imap)/test', route(async (req, res) => {
  const a = actorOf(req);
  const kind = req.params.kind.toUpperCase() as 'SMTP' | 'IMAP';
  const { customerId } = parse(z.object({ customerId: z.string() }), req.body);
  await customerAccess(a, customerId);
  const d = await db();
  if (kind === 'SMTP') {
    const conn = await d.connection.findUnique({ where: { customerId_kind: { customerId, kind } } });
    if (!conn) throw error.badRequest('Add the sender email first');
    try {
      const { smtp } = await senderFor(customerId);
      await testSmtp(smtp);
      await d.connection.update({ where: { id: conn.id }, data: { status: 'CONNECTED', lastCheckedAt: new Date(), lastError: null } });
      return res.json({ ok: true });
    } catch (e: any) {
      await d.connection.update({ where: { id: conn.id }, data: { status: 'ERROR', lastCheckedAt: new Date(), lastError: String(e.message).slice(0, 300) } });
      return res.json({ ok: false, error: String(e.message).slice(0, 300) });
    }
  }
  const s = await loadSecret<any>(customerId, kind);
  if (!s) throw error.badRequest('This mailbox is not connected');
  const settings = { ...(s.conn.meta as any), ...s.secret };
  try {
    await testImap(settings);
    await d.connection.update({ where: { id: s.conn.id }, data: { status: 'CONNECTED', lastCheckedAt: new Date(), lastError: null } });
    res.json({ ok: true });
  } catch (e: any) {
    await d.connection.update({ where: { id: s.conn.id }, data: { status: 'ERROR', lastCheckedAt: new Date(), lastError: String(e.message).slice(0, 300) } });
    res.json({ ok: false, error: String(e.message).slice(0, 300) });
  }
}));

router.delete('/:kind(linkedin|smtp|imap)', route(async (req, res) => {
  const a = actorOf(req);
  const kind = req.params.kind.toUpperCase() as ConnectionKind;
  const customerId = String(req.query.customerId || '');
  await customerAccess(a, customerId);
  if (a.role === 'CUSTOMER' && kind !== 'LINKEDIN') throw error.forbidden('Ask your Voilacode team to change mailbox settings.');
  const d = await db();
  await d.connection.updateMany({ where: { customerId, kind }, data: { status: 'DISCONNECTED', secretEnc: null, lastError: null } });
  await audit(req, `connection.${kind.toLowerCase()}_disconnected`, { customerId, entityType: 'connection' });
  res.json({ ok: true });
}));

export default router;
