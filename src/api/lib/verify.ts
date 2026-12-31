/**
 * Prospect verification helpers: domains, company website confirmation, email checks, confidence.
 * Contact details are only ever taken from the organisation's own public pages, with the source
 * URL recorded. Addresses are never guessed from name patterns.
 */
import dns from 'node:dns/promises';
import { env } from './env.js';

const MULTI_TLD = ['co.in', 'co.uk', 'com.au', 'co.nz', 'org.in', 'net.in', 'ac.in', 'gov.in', 'com.sg', 'co.za', 'com.br'];
export const PLATFORM_DOMAINS = ['linkedin.com', 'facebook.com', 'instagram.com', 'twitter.com', 'x.com', 'youtube.com', 'medium.com', 'reddit.com', 'quora.com', 'justdial.com', 'indiamart.com', 'sulekha.com', 'glassdoor.com', 'indeed.com', 'naukri.com', 'wikipedia.org', 'crunchbase.com', 'zaubacorp.com', 'tofler.in', 'yelp.com', 'clutch.co', 'goodfirms.co', 'upwork.com', 'fiverr.com', 'freelancer.com'];
export const FREE_MAIL = ['gmail.com', 'yahoo.com', 'yahoo.co.in', 'hotmail.com', 'outlook.com', 'live.com', 'rediffmail.com', 'icloud.com', 'proton.me', 'protonmail.com', 'aol.com', 'zoho.com'];
const ROLE_LOCAL = /^(noreply|no-reply|donotreply|privacy|abuse|postmaster|webmaster|careers|jobs|hr|recruitment)@/;

export function registrableDomain(urlOrHost: string): string | null {
  try {
    const host = (urlOrHost.includes('://') ? new URL(urlOrHost).hostname : urlOrHost).toLowerCase().replace(/^www\./, '');
    const parts = host.split('.');
    if (parts.length < 2) return null;
    const last2 = parts.slice(-2).join('.');
    return MULTI_TLD.includes(last2) && parts.length >= 3 ? parts.slice(-3).join('.') : last2;
  } catch { return null; }
}

export const isPlatformDomain = (d: string | null) => !!d && PLATFORM_DOMAINS.some((p) => d === p || d.endsWith(`.${p}`));

/** Rough company-name match between the AI's reading and the website's title. */
export function nameMatches(company: string, title: string, domain: string) {
  const norm = (s: string) => s.toLowerCase().replace(/&/g, 'and').replace(/\b(pvt|private|ltd|limited|llp|inc|llc|co|company|the)\b/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  const a = norm(company); const t = norm(title); const dm = domain.split('.')[0].replace(/[^a-z0-9]/g, '');
  if (!a) return false;
  const words = a.split(' ').filter((w) => w.length > 2);
  const hits = words.filter((w) => t.includes(w) || dm.includes(w)).length;
  return words.length ? hits / words.length >= 0.5 : t.includes(a) || dm.includes(a.replace(/ /g, ''));
}

export async function checkEmail(email: string, companyDomain: string | null): Promise<{ status: 'VALID' | 'RISKY' | 'INVALID'; reasons: string[] }> {
  const reasons: string[] = [];
  const e = email.toLowerCase();
  if (!/^[^\s@]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(e)) return { status: 'INVALID', reasons: ['Not a valid address'] };
  const domain = e.split('@')[1];
  if (ROLE_LOCAL.test(e)) return { status: 'INVALID', reasons: ['Not a sales contact (no-reply, careers or privacy mailbox)'] };
  let mx = false;
  if (env.providerMode === 'mock') mx = !domain.includes('nomx');
  else { try { mx = (await dns.resolveMx(domain)).length > 0; } catch { mx = false; } }
  if (!mx) return { status: 'INVALID', reasons: ['The domain does not accept email (no MX record)'] };
  reasons.push('Domain accepts email (MX record found)');
  if (FREE_MAIL.includes(domain)) { reasons.push('Personal mailbox provider'); return { status: 'RISKY', reasons }; }
  if (companyDomain && registrableDomain(domain) !== companyDomain) { reasons.push('Different domain from the company website'); return { status: 'RISKY', reasons }; }
  reasons.push('Matches the company domain');
  return { status: 'VALID', reasons };
}

/** First number that is clearly a phone number. Dates, registration numbers and long ids are skipped. */
export function businessPhone(candidates: string[]): string | null {
  for (const raw of candidates) {
    const p = raw.replace(/\s+/g, ' ').trim();
    const digits = p.replace(/\D/g, '');
    if (/\b(19|20)\d{2}\s*[-./]\s*(19|20)?\d{2}\b/.test(p) || /^(\d)\1+$/.test(digits)) continue;
    const international = p.startsWith('+') && digits.length >= 10 && digits.length <= 15;
    const indian = /^(0|91|0091)?[6-9]\d{9}$/.test(digits) || /^0[1-9]\d{9}$/.test(digits) || /^1800\d{6,7}$/.test(digits);
    const formatted = digits.length === 10 && /^\(?\d{3}\)?[ .-]\d{3}[ .-]\d{4}$/.test(p);
    if (international || indian || formatted) return p.slice(0, 40);
  }
  return null;
}

export function confidence(c: { identityConfirmed: boolean; websiteReachable: boolean; emailStatus: string; evidenceVerbatim: boolean; dated: boolean }) {
  let s = 0;
  if (c.identityConfirmed) s += 35;
  if (c.websiteReachable) s += 15;
  if (c.emailStatus === 'VALID') s += 25; else if (c.emailStatus === 'RISKY') s += 10;
  if (c.evidenceVerbatim) s += 15;
  if (c.dated) s += 10;
  return Math.min(100, s);
}
