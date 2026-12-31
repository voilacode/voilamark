/**
 * Lead Finder pipeline: plan queries → search (Serper) → store raw results → verify each one.
 * Raw results are never treated as leads. Verification establishes company identity, relevance,
 * buying intent, contact details from the company's own pages, and a confidence score.
 */
import crypto from 'node:crypto';
import type { Job } from '@prisma/client';
import { db, audit } from '../lib/core.js';
import { enqueue, PermanentError } from '../lib/queue.js';
import { search } from '../lib/providers/serper.js';
import { generateJson, ProviderUnavailable } from '../lib/providers/openai.js';
import { QueryPlanSchema, queryPlanPrompt, ProspectAssessmentSchema, prospectPrompt, brandContext } from '../lib/ai.js';
import { BudgetError } from '../lib/usage.js';
import { fetchPage, pickInformativeLinks } from '../lib/web-fetch.js';
import { registrableDomain, isPlatformDomain, nameMatches, checkEmail, businessPhone, confidence } from '../lib/verify.js';
import { mergeWebsiteLinks } from '../lib/people.js';
import { isSuppressed } from '../lib/unsubscribe.js';
import { notifyUsers } from '../lib/notify.js';
import { getSetting } from '../lib/settings.js';

const JOB_BOARDS = '-site:indeed.com -site:naukri.com -site:glassdoor.com -site:monster.com -site:shine.com -site:foundit.in';

export function fallbackQueries(mode: string, brief: string, f: any, max: number) {
  const loc = f.location ? ` ${f.location}` : '';
  const what = f.requirement || brief;
  if (mode === 'REQUIREMENT') {
    return [
      `"looking for" ${what}${loc} ${JOB_BOARDS}`,
      `site:linkedin.com/posts ("looking for" OR "need" OR "recommend") ${what}${loc}`,
      `("request for proposal" OR "seeking vendor" OR "RFP") ${what}${loc}`,
    ].slice(0, max);
  }
  const kind = f.businessType || f.industry || brief;
  return [`${kind}${loc} ${JOB_BOARDS} -site:justdial.com`, `${kind}${loc} "about us"`, `${kind}${loc} "contact us"`].slice(0, max);
}

const isBlocked = (e: any) => e instanceof BudgetError || e instanceof ProviderUnavailable;

export async function runDiscovery(job: Job) {
  const { searchId } = job.payload as { searchId: string };
  const d = await db();
  const s = await d.discoverySearch.findUniqueOrThrow({ where: { id: searchId } });
  if (['SUCCEEDED', 'CANCELLED'].includes(s.status)) return;
  await d.discoverySearch.update({ where: { id: s.id }, data: { status: 'RUNNING' } });
  const f = s.filters as any;
  const [c, b] = await Promise.all([d.customer.findUniqueOrThrow({ where: { id: s.customerId } }), d.brandProfile.findUnique({ where: { customerId: s.customerId } })]);
  const max = Math.min(Math.max(Number(f.maxQueries) || 3, 1), 5);
  try {
    let queries = (s.queries as string[]) ?? [];
    if (!queries.length) {
      try {
        const p = queryPlanPrompt(brandContext(c, b), s.mode, s.brief, f, max);
        queries = (await generateJson({ customerId: c.id, purpose: 'DISCOVERY_QUERIES', system: p.system, user: p.user, schema: QueryPlanSchema, idempotencyKey: `plan:${s.id}`, credits: 0, refId: s.id, maxOutputTokens: 3000 })).data.queries.slice(0, max);
      } catch (e) {
        if (!isBlocked(e)) throw e;
        queries = fallbackQueries(s.mode, s.brief, f, max); // AI not available: deterministic queries
      }
      await d.discoverySearch.update({ where: { id: s.id }, data: { queries } });
    }
    const excl: string[] = [...(f.exclusions ?? []), ...(b?.exclusions ?? [])].map((x: string) => x.toLowerCase()).filter(Boolean);
    let total = 0;
    const newIds: string[] = [];
    for (let i = 0; i < queries.length; i++) {
      let results;
      try {
        results = await search({ customerId: c.id, query: queries[i], idempotencyKey: `search:${s.id}:${i}`, freshnessDays: s.mode === 'REQUIREMENT' ? f.freshnessDays ?? 90 : null, country: f.country, createdById: s.createdById, refId: s.id });
      } catch (e: any) {
        if (e?.message === 'ALREADY_DONE') continue; // this query ran in an earlier attempt; its results are stored
        throw e;
      }
      for (const r of results) {
        const blob = `${r.title} ${r.snippet} ${r.link}`.toLowerCase();
        if (excl.some((x) => blob.includes(x))) continue;
        const urlHash = crypto.createHash('sha256').update(r.link.split('#')[0]).digest('hex');
        const exists = await d.discoveryResult.findUnique({ where: { customerId_urlHash: { customerId: c.id, urlHash } } });
        total++;
        if (exists) continue;
        const row = await d.discoveryResult.create({ data: { customerId: c.id, searchId: s.id, url: r.link, urlHash, title: r.title.slice(0, 300), snippet: r.snippet.slice(0, 1000), domain: registrableDomain(r.link), publishedAt: r.publishedAt, dateSource: r.dateSource, position: r.position, query: queries[i] } });
        newIds.push(row.id);
      }
    }
    for (const id of newIds.slice(0, 30)) await enqueue({ type: 'prospect.verify', customerId: c.id, payload: { resultId: id }, dedupeKey: `verify:${id}`, maxAttempts: 2 });
    const stored = await d.discoveryResult.count({ where: { searchId: s.id } });
    const count = Math.max(total, stored, s.resultCount);
    await d.discoverySearch.update({ where: { id: s.id }, data: { status: 'SUCCEEDED', resultCount: count, finishedAt: new Date(), error: newIds.length || stored ? null : count ? 'All results were already known or excluded.' : 'The search returned no usable results.' } });
    await audit(null, 'discovery.completed', { customerId: c.id, entityType: 'discovery_search', entityId: s.id, meta: { results: total, newResults: newIds.length, newProspects: 0 } });
    if (s.createdById) await notifyUsers([s.createdById], { customerId: c.id, kind: 'DISCOVERY', title: `Lead Finder: ${newIds.length} new results for ${c.name}`, body: 'Verification is running; verified prospects appear in Lead Finder.', link: `/lead-finder?customer=${c.id}&search=${s.id}` });
  } catch (e: any) {
    await d.discoverySearch.update({ where: { id: s.id }, data: { status: isBlocked(e) ? 'BLOCKED' : 'FAILED', error: String(e?.message || e).slice(0, 300), finishedAt: new Date() } });
    if (isBlocked(e)) throw new PermanentError(e.message);
    throw e;
  }
}

const normText = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
/** The AI sometimes writes a placeholder instead of leaving a field empty. */
const stated = (s?: string | null) => { const t = (s ?? '').trim(); return /^(unknown|none|n\/?a|not (stated|specified|available|mentioned|found))\.?$/i.test(t) ? '' : t; };

type Profile = { summary: string; services: string[]; size: string; phoneSourceUrl: string | null };
/** Newer details win; an empty new value never erases what an earlier source said. */
const mergeProfile = (old: Partial<Profile> | undefined, next: Profile): Profile => ({
  summary: next.summary || old?.summary || '',
  services: next.services.length ? next.services : old?.services ?? [],
  size: next.size || old?.size || '',
  phoneSourceUrl: old?.phoneSourceUrl ?? next.phoneSourceUrl,
});

export async function verifyProspect(job: Job) {
  const { resultId, run } = job.payload as { resultId: string; run?: string }; // run: set when a person asks to verify again
  const d = await db();
  const r = await d.discoveryResult.findUniqueOrThrow({ where: { id: resultId } });
  if (r.prospectId) return;
  const s = await d.discoverySearch.findUniqueOrThrow({ where: { id: r.searchId } });
  const [c, b] = await Promise.all([d.customer.findUniqueOrThrow({ where: { id: r.customerId } }), d.brandProfile.findUnique({ where: { customerId: r.customerId } })]);
  const checks: Record<string, { ok: boolean | null; note: string }> = {};

  // 1. Read the source page when allowed (never LinkedIn or other platforms: snippet only).
  const sourceDomain = r.domain;
  const onPlatform = isPlatformDomain(sourceDomain);
  let pageText = '';
  let pageEmails: Array<{ email: string; url: string }> = [];
  const pagePhones: Array<{ phone: string; url: string }> = [];
  const addPhones = (p: { url: string; phones: string[] }) => pagePhones.push(...p.phones.map((phone) => ({ phone, url: p.url })));
  if (!onPlatform) {
    try {
      const p = await fetchPage(r.url);
      pageText = p.text;
      pageEmails = p.emails.map((email) => ({ email, url: p.url }));
      addPhones(p);
      checks.source = { ok: true, note: 'Source page read (robots.txt allowed)' };
    } catch (e: any) { checks.source = { ok: null, note: `Source page not read: ${String(e.message).slice(0, 120)}` }; }
  } else checks.source = { ok: null, note: `${sourceDomain} is a platform; only the search snippet is used` };

  // 2. AI relevance, buyer/vendor, intent and fit (grounded in the text above).
  let a: any;
  let aiBlocked = '';
  try {
    const p = prospectPrompt(brandContext(c, b), s.mode, s.brief, { title: r.title, snippet: r.snippet ?? '', url: r.url, date: r.publishedAt?.toISOString().slice(0, 10), pageText });
    a = (await generateJson({ customerId: c.id, purpose: 'VERIFY_PROSPECT', system: p.system, user: p.user, schema: ProspectAssessmentSchema, idempotencyKey: run ? `verify:${r.id}:${run}` : `verify:${r.id}`, credits: (await getSetting('credits')).verify, refId: r.id, maxOutputTokens: 3000 })).data;
  } catch (e) {
    if (!isBlocked(e)) throw e;
    a = null;
    aiBlocked = String((e as Error).message ?? '');
  }

  // 3. Company identity: the company's own website must exist and its title must match the name.
  const companyName = stated(a?.companyName);
  let website: string | null = null;
  if (!onPlatform && sourceDomain) website = `https://${sourceDomain}`;
  else if (a?.website) {
    const dom = registrableDomain(a.website);
    // Only accept a website that is actually written in the text we have (no invented domains).
    if (dom && !isPlatformDomain(dom) && normText(`${r.snippet} ${pageText}`).includes(dom)) website = `https://${dom}`;
  }
  const domain = website ? registrableDomain(website) : null;
  let identityConfirmed = false; let websiteReachable = false;
  let siteLinkedin: string[] = [];
  if (website && companyName) {
    try {
      const home = await fetchPage(website);
      websiteReachable = true;
      identityConfirmed = nameMatches(companyName, `${home.title} ${home.description}`, domain!);
      checks.identity = { ok: identityConfirmed, note: identityConfirmed ? `Website title “${home.title.slice(0, 80)}” matches` : `Website title “${home.title.slice(0, 80)}” does not clearly match “${companyName}”` };
      pageEmails.push(...home.emails.map((email) => ({ email, url: home.url })));
      addPhones(home);
      if (identityConfirmed) siteLinkedin = home.linkedin;
      if (!pageEmails.length || !businessPhone(pagePhones.map((x) => x.phone))) {
        const contact = pickInformativeLinks(home.links, 6).find((l) => /contact/.test(l));
        if (contact) { try { const cp = await fetchPage(contact); pageEmails.push(...cp.emails.map((email) => ({ email, url: cp.url }))); addPhones(cp); } catch { /* skip */ } }
      }
    } catch (e: any) { checks.identity = { ok: false, note: `Company website not reachable: ${String(e.message).slice(0, 100)}` }; }
  } else checks.identity = { ok: null, note: companyName ? 'No company website found in the source' : 'Company not identified' };

  // 4. Contact details only from the company's own pages; checked, never guessed.
  let email: string | null = null; let emailSourceUrl: string | null = null; let emailStatus = 'NONE';
  const candidates = pageEmails.filter((x) => !domain || registrableDomain(x.email.split('@')[1]) === domain).concat(pageEmails);
  for (const cand of candidates) {
    const chk = await checkEmail(cand.email, domain);
    if (chk.status === 'INVALID') continue;
    if (await isSuppressed(c.id, cand.email)) { checks.contact = { ok: false, note: `${cand.email} is on the suppression list` }; continue; }
    email = cand.email; emailSourceUrl = cand.url; emailStatus = chk.status;
    checks.contact = { ok: chk.status === 'VALID', note: `${cand.email} found on ${new URL(cand.url).pathname || '/'} · ${chk.reasons.join('; ')}` };
    break;
  }
  if (!checks.contact) checks.contact = { ok: false, note: 'No business email published on the company website' };

  // A phone number is kept only when the website is confirmed to be the company's own.
  const phone = identityConfirmed ? businessPhone(pagePhones.map((x) => x.phone)) : null;
  const inSource = (s: string) => !!s && normText(`${r.title} ${r.snippet} ${pageText}`).includes(normText(s));
  const size = stated(a?.companySize);
  const profile = {
    summary: stated(a?.companySummary),
    services: ((a?.companyServices ?? []) as string[]).map(stated).filter(Boolean),
    size: inSource(size) ? size : '', // shown only when the source says it
    phoneSourceUrl: phone ? pagePhones.find((x) => x.phone.replace(/\s+/g, ' ').trim().startsWith(phone))?.url ?? null : null,
  };
  const requirement = stated(a?.requirement);

  // 5. Evidence and scores.
  const quote = a?.evidenceQuote?.trim() || '';
  const evidenceVerbatim = !!quote && normText(`${r.title} ${r.snippet} ${pageText}`).includes(normText(quote).slice(0, 120));
  checks.evidence = { ok: s.mode === 'REQUIREMENT' ? evidenceVerbatim : null, note: quote ? (evidenceVerbatim ? 'Evidence quote found verbatim in the source' : 'Evidence quote could not be matched to the source; ignored') : 'No explicit requirement stated' };
  checks.relevance = a ? { ok: a.isRelevant && !a.isVendorOrJobPost, note: (a.reasons ?? []).join(' · ') || (a.isVendorOrJobPost ? 'Seller, agency or job post' : '') } : { ok: null, note: `Not checked by AI: ${aiBlocked || 'AI is not available'}` };
  const conf = confidence({ identityConfirmed, websiteReachable, emailStatus, evidenceVerbatim, dated: !!r.publishedAt });
  const fit = a?.fitScore ?? null;
  const intent = a ? (evidenceVerbatim ? a.intentScore : Math.min(a.intentScore, 20)) : null;

  let status: string;
  let rejectReason: string | null = null;
  if (a && (!a.isRelevant || a.isVendorOrJobPost)) { status = 'REJECTED'; rejectReason = a.isVendorOrJobPost ? 'Seller, agency or job post, not a buyer' : 'Does not match the target audience'; }
  else if (a && identityConfirmed && emailStatus === 'VALID' && (fit ?? 0) >= 50 && (s.mode === 'GENERAL' || (intent ?? 0) >= 40)) status = 'VERIFIED';
  else status = 'NEEDS_VERIFICATION';

  const dedupeKey = domain ?? r.url.split('?')[0].toLowerCase();
  const evidence = [{ url: r.url, title: r.title, quote: evidenceVerbatim ? quote : '', date: r.publishedAt?.toISOString() ?? null }];
  const existing = await d.prospect.findUnique({ where: { customerId_dedupeKey: { customerId: c.id, dedupeKey } } });
  let prospectId: string;
  if (existing) {
    const merged = [...(existing.evidence as any[]), ...evidence].filter((x, i, arr) => arr.findIndex((y) => y.url === x.url) === i).slice(0, 10);
    const keep = ['IN_CAMPAIGN', 'REPLIED', 'INTERESTED', 'CONVERTED', 'SUPPRESSED'].includes(existing.status);
    const upd = await d.prospect.update({
      where: { id: existing.id },
      data: {
        evidence: merged, sourceUrls: [...new Set([...existing.sourceUrls, r.url])],
        fitScore: Math.max(existing.fitScore ?? 0, fit ?? 0) || null, intentScore: Math.max(existing.intentScore ?? 0, intent ?? 0) || null, confidenceScore: Math.max(existing.confidenceScore ?? 0, conf),
        ...(keep || existing.status === 'VERIFIED' ? {} : { status, rejectReason }),
        ...(!existing.email && email ? { email, emailSourceUrl, emailStatus } : {}),
        ...(!stated(existing.requirement) && evidenceVerbatim && requirement ? { requirement } : {}),
        ...(!existing.phone && phone ? { phone } : {}),
        verification: { ...(existing.verification as any), profile: mergeProfile((existing.verification as any)?.profile, profile), people: mergeWebsiteLinks((existing.verification as any)?.people, siteLinkedin, website ?? r.url) } as any,
      },
    });
    prospectId = upd.id;
  } else {
    const p = await d.prospect.create({
      data: {
        customerId: c.id, dedupeKey, searchId: s.id, companyName: companyName || null, website, domain, industry: a?.industry || null, location: a?.location || null,
        personName: a?.personName && normText(`${r.title} ${r.snippet} ${pageText}`).includes(normText(a.personName)) ? a.personName : null,
        personTitle: a?.personTitle && normText(`${r.title} ${r.snippet} ${pageText}`).includes(normText(a.personTitle)) ? a.personTitle : null,
        email, emailSourceUrl, emailStatus, phone, requirement: evidenceVerbatim ? requirement || null : null, evidence, sourceUrls: [r.url],
        fitScore: fit, intentScore: intent, confidenceScore: conf, verification: { ...checks, profile, people: mergeWebsiteLinks(undefined, siteLinkedin, website ?? r.url) } as any, status, rejectReason,
      },
    });
    prospectId = p.id;
    if (status !== 'REJECTED') await d.discoverySearch.update({ where: { id: s.id }, data: { newProspects: { increment: 1 } } });
  }
  await d.discoveryResult.update({ where: { id: r.id }, data: { prospectId } });
}
