/**
 * Customer account connections: LinkedIn and Meta (Facebook Pages, Instagram) through their
 * official OAuth, the customer's sender email, and IMAP.
 * Secrets are encrypted with AES-256-GCM bound to the customer and connection type, never returned
 * to the browser, and only decrypted inside the API/worker when a job needs them.
 */
import express from 'express';
import { z } from 'zod';
import type { ConnectionKind } from '@prisma/client';
import { db, parse, route, error, audit, encryptSecret, decryptSecret, randomToken, sha256 } from '../../lib/core.js';
import { requireAuth, actorOf, customerAccess } from '../../lib/auth.js';
import { env } from '../../lib/env.js';
import * as li from '../../lib/providers/linkedin.js';
import * as meta from '../../lib/providers/meta.js';
import { testSmtp, testImap, type ImapSettings } from '../../lib/providers/mail.js';
import { senderFor, mailServerInfo, sendingAs } from '../../lib/sender.js';

const router = express.Router();

const aad = (customerId: string, kind: ConnectionKind) => `${customerId}:${kind}`;

export async function loadSecret<T>(customerId: string, kind: ConnectionKind): Promise<{ conn: any; secret: T } | null> {
  const d = await db();
  const conn = await d.connection.findUnique({ where: { customerId_kind: { customerId, kind } } });
  if (!conn?.secretEnc) return null;
  return { conn, secret: decryptSecret<T>(conn.secretEnc, aad(customerId, kind)) };
}

export const connectionJson = (x: any) => ({ kind: x.kind, status: x.status, account: x.account, label: x.label, scopes: x.scopes, expiresAt: x.expiresAt, lastCheckedAt: x.lastCheckedAt, lastError: x.lastError, meta: { host: x.meta?.host, port: x.meta?.port, secure: x.meta?.secure, fromEmail: x.meta?.fromEmail, fromName: x.meta?.fromName, replyTo: x.meta?.replyTo, shared: x.meta?.shared, authors: x.meta?.authors, defaultAuthor: x.meta?.defaultAuthor, pages: x.meta?.pages, defaultPage: x.meta?.defaultPage, accounts: x.meta?.accounts, defaultAccount: x.meta?.defaultAccount, mailbox: x.meta?.mailbox, lastSyncAt: x.meta?.lastSyncAt } });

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

/* ---------- Meta OAuth callback: one login connects Facebook Pages and linked Instagram accounts ---------- */
router.get('/meta/callback', route(async (req, res) => {
  const d = await db();
  const state = String(req.query.state || '');
  const row = state ? await d.oAuthState.findUnique({ where: { stateHash: sha256(state) } }) : null;
  if (row) await d.oAuthState.delete({ where: { id: row.id } });
  const back = (customerId: string | null, q: string) => res.redirect(`${env.appBaseUrl}${customerId ? `/customers/${customerId}` : '/customers'}?tab=connections&${q}`);
  if (!row || row.expiresAt < new Date() || row.provider !== 'meta') return back(row?.customerId ?? null, 'meta=expired');
  if (req.query.error) return back(row.customerId, 'meta=denied');
  try {
    const r = await meta.connect(String(req.query.code || ''));
    const customerId = row.customerId;
    const now = new Date();
    const pages = r.pages.map((p) => ({ id: p.id, name: p.name, picture: p.picture ?? null }));
    const accounts = r.pages.filter((p) => p.instagram).map((p) => ({ id: p.instagram!.id, username: p.instagram!.username, picture: p.instagram!.picture ?? null, pageId: p.id, pageName: p.name }));
    const fbPrev = (await d.connection.findUnique({ where: { customerId_kind: { customerId, kind: 'FACEBOOK' } } }))?.meta as any;
    const igPrev = (await d.connection.findUnique({ where: { customerId_kind: { customerId, kind: 'INSTAGRAM' } } }))?.meta as any;
    const fb = {
      status: (pages.length ? 'CONNECTED' : 'ERROR') as 'CONNECTED' | 'ERROR', account: r.userName, scopes: r.scopes, expiresAt: null, lastCheckedAt: now,
      lastError: pages.length ? null : 'No Facebook Pages were shared. Reconnect and select the Pages to manage.',
      secretEnc: encryptSecret({ pages: Object.fromEntries(r.pages.map((p) => [p.id, p.token])) }, aad(customerId, 'FACEBOOK')),
      meta: { pages, defaultPage: pages.some((p) => p.id === fbPrev?.defaultPage) ? fbPrev.defaultPage : pages[0]?.id ?? null, connectedBy: row.userId },
    };
    await d.connection.upsert({ where: { customerId_kind: { customerId, kind: 'FACEBOOK' } }, create: { customerId, kind: 'FACEBOOK', ...fb }, update: fb });
    if (accounts.length || igPrev) {
      const ig = {
        status: (accounts.length ? 'CONNECTED' : 'ERROR') as 'CONNECTED' | 'ERROR', account: accounts[0] ? `@${accounts[0].username}` : null, scopes: r.scopes, expiresAt: null, lastCheckedAt: now,
        lastError: accounts.length ? null : 'No Instagram professional account is linked to the shared Pages.',
        secretEnc: encryptSecret({ accounts: Object.fromEntries(r.pages.filter((p) => p.instagram).map((p) => [p.instagram!.id, p.token])) }, aad(customerId, 'INSTAGRAM')),
        meta: { accounts, defaultAccount: accounts.some((x) => x.id === igPrev?.defaultAccount) ? igPrev.defaultAccount : accounts[0]?.id ?? null, connectedBy: row.userId },
      };
      await d.connection.upsert({ where: { customerId_kind: { customerId, kind: 'INSTAGRAM' } }, create: { customerId, kind: 'INSTAGRAM', ...ig }, update: ig });
    }
    (req as any).actor = { id: row.userId };
    await audit(req, 'connection.meta_connected', { customerId, entityType: 'connection', meta: { pages: pages.length, instagram: accounts.length, scopes: r.scopes } });
    return back(customerId, `meta=connected&pages=${pages.length}&instagram=${accounts.length}`);
  } catch (e: any) {
    await d.connection.upsert({
      where: { customerId_kind: { customerId: row.customerId, kind: 'FACEBOOK' } },
      create: { customerId: row.customerId, kind: 'FACEBOOK', status: 'ERROR', lastError: String(e.message).slice(0, 300) },
      update: { status: 'ERROR', lastError: String(e.message).slice(0, 300) },
    });
    return back(row.customerId, 'meta=error');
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
    sendingAs: rows.some((r) => r.kind === 'SMTP') ? await sendingAs(customerId) : null,
    linkedin: { configured: li.linkedinConfigured() || env.providerMode === 'mock', organizationScopes: li.orgScopesEnabled(), apiVersion: li.apiVersion() },
    meta: { configured: meta.metaConfigured() || env.providerMode === 'mock', apiVersion: env.metaApiVersion, redirectUri: env.metaRedirectUri },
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

router.post('/meta/start', route(async (req, res) => {
  const a = actorOf(req);
  const { customerId } = parse(z.object({ customerId: z.string() }), req.body);
  await customerAccess(a, customerId);
  if (!meta.metaConfigured() && env.providerMode !== 'mock') throw error.conflict('Facebook and Instagram are not configured on this server. Add META_APP_ID and META_APP_SECRET from the Meta developer app.');
  const state = randomToken(24);
  const d = await db();
  await d.oAuthState.create({ data: { stateHash: sha256(state), customerId, userId: a.id, provider: 'meta', expiresAt: new Date(Date.now() + 10 * 60_000) } });
  res.json({ url: meta.authorizeUrl(state) });
}));

/** Default Facebook Page or Instagram account for new posts. */
router.put('/:kind(facebook|instagram)/default', route(async (req, res) => {
  const a = actorOf(req);
  const kind = req.params.kind.toUpperCase() as 'FACEBOOK' | 'INSTAGRAM';
  const { customerId, id } = parse(z.object({ customerId: z.string(), id: z.string() }), req.body);
  await customerAccess(a, customerId);
  const d = await db();
  const c = await d.connection.findUnique({ where: { customerId_kind: { customerId, kind } } });
  const m = (c?.meta ?? {}) as any;
  const list = kind === 'FACEBOOK' ? m.pages : m.accounts;
  if (!c || !(list ?? []).some((x: any) => x.id === id)) throw error.badRequest('That account is not available on this connection');
  await d.connection.update({ where: { id: c.id }, data: { meta: { ...m, [kind === 'FACEBOOK' ? 'defaultPage' : 'defaultAccount']: id }, ...(kind === 'INSTAGRAM' ? { account: `@${list.find((x: any) => x.id === id).username}` } : {}) } });
  res.json({ ok: true });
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
  res.json({ connection: connectionJson(conn), sendingAs: await sendingAs(body.customerId) });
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

router.delete('/:kind(linkedin|smtp|imap|facebook|instagram)', route(async (req, res) => {
  const a = actorOf(req);
  const kind = req.params.kind.toUpperCase() as ConnectionKind;
  const customerId = String(req.query.customerId || '');
  await customerAccess(a, customerId);
  if (a.role === 'CUSTOMER' && !['LINKEDIN', 'FACEBOOK', 'INSTAGRAM'].includes(kind)) throw error.forbidden('Ask your Voilacode team to change mailbox settings.');
  const d = await db();
  await d.connection.updateMany({ where: { customerId, kind }, data: { status: 'DISCONNECTED', secretEnc: null, lastError: null } });
  await audit(req, `connection.${kind.toLowerCase()}_disconnected`, { customerId, entityType: 'connection' });
  res.json({ ok: true });
}));

export default router;
