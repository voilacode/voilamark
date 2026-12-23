/**
 * Public endpoints (no sign-in): branded enquiry forms, email unsubscribe and signed media links.
 * These are exempt from the CSRF header check by design and protected instead by rate limits,
 * signed tokens, a honeypot, a minimum fill time, strict validation and duplicate detection.
 */
import express from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { db, route, error, hmac, timingSafeEqual, isEmail, audit, security, log } from '../../lib/core.js';
import { enqueue } from '../../lib/queue.js';
import { notifyUsers, customerAudience } from '../../lib/notify.js';
import { readAsset, checkPublicMediaToken } from '../../lib/assets.js';
import sharp from 'sharp';
import { env } from '../../lib/env.js';
import { verifyUnsubscribe, suppress } from '../../lib/unsubscribe.js';

const router = express.Router();
const logger = log('public');
const limiter = (n: number, ms: number, k: string) => (env.isTest ? (_r: any, _s: any, nx: any) => nx() : security.requests(n, ms, { keyGenerator: (req: any) => `${k}:${req.ip}`, message: 'Too many requests. Please try again in a few minutes.' }));

/* ---------- Signed media links (Instagram fetches post media from here) ---------- */
router.get('/media/:token', limiter(300, 60_000, 'media'), route(async (req, res) => {
  const id = checkPublicMediaToken(req.params.token);
  if (!id) throw error.notFound('Link expired');
  const d = await db();
  const asset = await d.asset.findFirst({ where: { id, deletedAt: null } });
  if (!asset) throw error.notFound('Not found');
  let buf = await readAsset(asset.storageKey);
  let mime = asset.mime;
  if (mime.startsWith('image/') && mime !== 'image/jpeg') { buf = await sharp(buf).flatten({ background: '#ffffff' }).jpeg({ quality: 92 }).toBuffer(); mime = 'image/jpeg'; }
  res.setHeader('Content-Type', mime);
  res.setHeader('Cache-Control', 'private, max-age=600');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Robots-Tag', 'noindex');
  res.end(buf);
}));

/* ---------- Enquiry forms ---------- */
const renderToken = (slug: string, ts = Date.now()) => `${ts}.${hmac(`form:${slug}:${ts}`).slice(0, 32)}`;
function checkRenderToken(slug: string, token: string) {
  const [ts, sig] = String(token || '').split('.');
  const t = Number(ts);
  if (!t || !sig || !timingSafeEqual(sig, hmac(`form:${slug}:${t}`).slice(0, 32))) return 'invalid';
  const age = Date.now() - t;
  if (age < (env.isTest ? 0 : 2500)) return 'too-fast';
  if (age > 6 * 3600_000) return 'expired';
  return 'ok';
}

router.get('/forms/:slug', limiter(120, 60_000, 'form-view'), route(async (req, res) => {
  const d = await db();
  const form = await d.enquiryForm.findUnique({ where: { slug: req.params.slug } });
  if (!form || !form.isActive) throw error.notFound('This form is no longer available.');
  const [c, b] = await Promise.all([d.customer.findUnique({ where: { id: form.customerId } }), d.brandProfile.findUnique({ where: { customerId: form.customerId } })]);
  if (!c || c.status === 'ARCHIVED') throw error.notFound('This form is no longer available.');
  const services = ((b?.services as any[]) ?? []).map((s) => s.name).filter(Boolean);
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    form: { headline: form.headline, intro: form.intro, fields: form.fields, submitLabel: form.submitLabel, successMessage: form.successMessage, consentText: form.consentText },
    brand: { name: c.name, website: c.website, colors: b?.colors ?? [], font: b?.headingFont ?? 'Plus Jakarta Sans', hasLogo: !!b?.logoAssetId, services },
    token: renderToken(form.slug),
  });
}));

router.get('/forms/:slug/logo', route(async (req, res) => {
  const d = await db();
  const form = await d.enquiryForm.findUnique({ where: { slug: req.params.slug } });
  if (!form?.isActive) throw error.notFound('Not found');
  const b = await d.brandProfile.findUnique({ where: { customerId: form.customerId } });
  const logo = b?.logoAssetId ? await d.asset.findUnique({ where: { id: b.logoAssetId } }) : null;
  if (!logo) throw error.notFound('Not found');
  res.setHeader('Content-Type', logo.mime);
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.end(await readAsset(logo.storageKey));
}));

const norm = (s: unknown) => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

router.post('/forms/:slug/submit', limiter(6, 10 * 60_000, 'form-submit'), route(async (req, res) => {
  const d = await db();
  const form = await d.enquiryForm.findUnique({ where: { slug: req.params.slug } });
  if (!form || !form.isActive) throw error.notFound('This form is no longer available.');
  const body = (req.body ?? {}) as Record<string, unknown>;

  // 1. Spam protection: honeypot, signed render token with minimum fill time, link flood.
  const silentOk = () => res.json({ ok: true, message: form.successMessage });
  if (String(body.website_url ?? '').trim()) { logger.info('Honeypot triggered', { formId: form.id }); return silentOk(); }
  const tok = checkRenderToken(form.slug, String(body._t ?? ''));
  if (tok === 'invalid' || tok === 'expired') throw error.badRequest('This form has expired. Reload the page and try again.');
  if (tok === 'too-fast') return silentOk();

  // 2. Validation against the form's own field definitions.
  const fields = form.fields as Array<{ key: string; type: string; label: string; required: boolean; options?: string[] }>;
  const data: Record<string, string> = {};
  for (const f of fields) {
    const raw = body[f.key];
    const v = typeof raw === 'string' ? raw.trim() : raw == null ? '' : String(raw).trim();
    if (f.required && !v) throw error.badRequest(`${f.label} is required`);
    if (!v) continue;
    const max = f.type === 'textarea' ? 4000 : 300;
    if (v.length > max) throw error.badRequest(`${f.label} is too long`);
    if (f.type === 'email' && !isEmail(v)) throw error.badRequest('Enter a valid email address');
    if (f.type === 'tel' && !/^[+()\d\s.-]{7,20}$/.test(v)) throw error.badRequest('Enter a valid phone number');
    if ((f.type === 'select' || f.type === 'radio') && f.options?.length && !f.options.includes(v)) throw error.badRequest(`Choose an option for ${f.label}`);
    data[f.key] = v;
  }
  if (body.consent !== true && body.consent !== 'true' && body.consent !== 'on') throw error.badRequest('Please confirm that we may contact you');
  const links = Object.values(data).join(' ').match(/https?:\/\//g)?.length ?? 0;
  if (links > 3) return silentOk();

  // 3. Duplicate detection: same person, same form, same requirement within 24 hours.
  const identity = norm(data.email) || norm(data.phone);
  const dedupeHash = crypto.createHash('sha256').update(`${form.id}|${identity}|${norm(data.requirements ?? data.service ?? '')}`).digest('hex');
  const recent = await d.enquiry.findFirst({ where: { formId: form.id, dedupeHash, createdAt: { gte: new Date(Date.now() - 86400_000) } } });
  const src = { ...(req.query as Record<string, unknown>), ...body };
  const utm = Object.fromEntries(['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'src'].map((k) => [k, typeof src[k] === 'string' ? String(src[k]).slice(0, 120) : undefined]).filter(([, v]) => v));
  const platform = String((utm as any).src || form.platform).toUpperCase().replace(/[^A-Z_]/g, '').slice(0, 20) || form.platform;

  if (recent) {
    await d.enquiry.create({ data: { customerId: form.customerId, formId: form.id, leadId: recent.leadId, data, platform, campaign: form.campaign, utm, consent: true, consentText: form.consentText, dedupeHash, ipHash: hmac(String(req.ip)), userAgent: String(req.get('user-agent') || '').slice(0, 200), isDuplicate: true } });
    return silentOk();
  }

  // 4. Store in the customer's workspace as a new enquiry and lead, with source and campaign.
  const lead = await d.lead.create({
    data: {
      customerId: form.customerId, source: 'INBOUND_FORM', stage: 'NEW_ENQUIRY',
      name: data.fullName || data.email || data.phone || 'Website visitor', company: data.company || null, email: data.email?.toLowerCase() || null, phone: data.phone || null,
      requirement: data.requirements || data.service || null, preferredContact: data.contactMethod || null, budgetRange: data.budget || null,
      platform, campaign: form.campaign, formId: form.id,
    },
  });
  const enquiry = await d.enquiry.create({ data: { customerId: form.customerId, formId: form.id, leadId: lead.id, data, platform, campaign: form.campaign, utm, consent: true, consentText: form.consentText, dedupeHash, ipHash: hmac(String(req.ip)), userAgent: String(req.get('user-agent') || '').slice(0, 200) } });
  await d.lead.update({ where: { id: lead.id }, data: { lastContactAt: new Date() } });
  await d.leadActivity.create({ data: { customerId: form.customerId, leadId: lead.id, kind: 'ENQUIRY', body: `Enquiry via “${form.name}”${form.campaign ? ` (${form.campaign})` : ''} on ${platform.toLowerCase()}`, meta: { enquiryId: enquiry.id, formId: form.id } } });
  const { leadEmployee, customerUsers } = await customerAudience(form.customerId);
  if (leadEmployee) await d.lead.update({ where: { id: lead.id }, data: { assignedToId: leadEmployee } });
  await audit(null, 'enquiry.received', { customerId: form.customerId, entityType: 'lead', entityId: lead.id, meta: { name: lead.name, company: lead.company, form: form.name, platform } });

  // 5. Notify the assigned employee and the customer; summarise with AI in the background.
  const title = `New enquiry from ${lead.name}${lead.company ? ` (${lead.company})` : ''}`;
  await notifyUsers(leadEmployee ? [leadEmployee] : [], { customerId: form.customerId, kind: 'ENQUIRY', title, body: lead.requirement?.slice(0, 160), link: `/crm?customer=${form.customerId}&lead=${lead.id}`, email: true });
  await notifyUsers(customerUsers, { customerId: form.customerId, kind: 'ENQUIRY', title, body: lead.requirement?.slice(0, 160), link: `/portal/leads?lead=${lead.id}`, email: true });
  await enqueue({ type: 'enquiry.summarize', customerId: form.customerId, payload: { leadId: lead.id, enquiryId: enquiry.id }, dedupeKey: `enquiry.summary:${enquiry.id}`, maxAttempts: 2 });

  res.status(201).json({ ok: true, message: form.successMessage });
}));

/* ---------- Unsubscribe (RFC 8058 one-click POST and a confirmation page) ---------- */
router.get('/unsubscribe/:token', limiter(60, 60_000, 'unsub'), route(async (req, res) => {
  const v = verifyUnsubscribe(req.params.token);
  if (!v) throw error.badRequest('This unsubscribe link is not valid.');
  const d = await db();
  const c = await d.customer.findUnique({ where: { id: v.customerId }, select: { name: true } });
  const already = await d.suppression.findUnique({ where: { customerId_email: { customerId: v.customerId, email: v.email } } });
  res.json({ business: c?.name ?? '', email: v.email.replace(/(^.).*(@.*$)/, '$1•••$2'), unsubscribed: !!already });
}));

router.post('/unsubscribe/:token', limiter(30, 60_000, 'unsub'), route(async (req, res) => {
  const v = verifyUnsubscribe(req.params.token);
  if (!v) throw error.badRequest('This unsubscribe link is not valid.');
  await suppress(v.customerId, v.email, 'UNSUBSCRIBE');
  await audit(null, 'email.unsubscribed', { customerId: v.customerId, entityType: 'suppression', meta: { via: req.get('content-type')?.includes('urlencoded') ? 'one-click' : 'page' } });
  res.json({ ok: true });
}));

export default router;
