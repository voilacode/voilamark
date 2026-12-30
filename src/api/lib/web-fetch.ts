/**
 * Fetching public web pages safely (website analysis and prospect verification).
 *  - http(s) only; the hostname must resolve to public addresses (no SSRF into private networks)
 *  - robots.txt is obeyed for our user agent
 *  - strict timeouts, size cap, limited redirects (each hop re-checked)
 */
import dns from 'node:dns/promises';
import net from 'node:net';
import robotsParser from 'robots-parser';
import { env } from './env.js';

export const USER_AGENT = 'VoilaMarkBot/1.0 (+https://voilacode.com/voilamark-bot)';
const MAX_BYTES = 1_500_000;

export class FetchBlocked extends Error {}

function isPrivateIp(ip: string) {
  if (net.isIPv6(ip)) {
    const v = ip.toLowerCase();
    if (v === '::1' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80') || v === '::') return true;
    if (v.startsWith('::ffff:')) return isPrivateIp(v.slice(7));
    return false;
  }
  const [a, b] = ip.split('.').map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

export async function assertPublicUrl(raw: string) {
  let u: URL;
  try { u = new URL(raw); } catch { throw new FetchBlocked('Invalid URL'); }
  if (!['http:', 'https:'].includes(u.protocol)) throw new FetchBlocked('Only http and https links can be fetched');
  if (u.username || u.password) throw new FetchBlocked('Links with credentials are not allowed');
  const host = u.hostname;
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) throw new FetchBlocked('Private hosts are not allowed');
  const addrs = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true })).map((x) => x.address);
  if (!addrs.length || addrs.some(isPrivateIp)) throw new FetchBlocked('This address is not on the public internet');
  return u;
}

const robotsCache = new Map<string, { at: number; robots: ReturnType<typeof robotsParser> | null }>();

export async function robotsAllowed(url: URL): Promise<boolean> {
  const key = url.origin;
  const hit = robotsCache.get(key);
  if (hit && Date.now() - hit.at < 3600_000) return hit.robots ? hit.robots.isAllowed(url.href, USER_AGENT) !== false : true;
  let robots: ReturnType<typeof robotsParser> | null = null;
  try {
    const r = await rawFetch(new URL('/robots.txt', url.origin).href, 5000);
    if (r.status === 200) robots = robotsParser(new URL('/robots.txt', url.origin).href, r.text);
    // 401/403 on robots.txt: treat the whole site as disallowed (conservative reading of RFC 9309)
    if (r.status === 401 || r.status === 403) { robotsCache.set(key, { at: Date.now(), robots: robotsParser('', 'User-agent: *\nDisallow: /') }); return false; }
  } catch { /* unreachable robots.txt: allowed */ }
  robotsCache.set(key, { at: Date.now(), robots });
  return robots ? robots.isAllowed(url.href, USER_AGENT) !== false : true;
}

async function rawFetch(url: string, timeoutMs: number, redirects = 3): Promise<{ status: number; text: string; finalUrl: string; contentType: string }> {
  const u = await assertPublicUrl(url);
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(u.href, { redirect: 'manual', signal: ctl.signal, headers: { 'User-Agent': USER_AGENT, Accept: 'text/html,application/xhtml+xml,text/plain;q=0.8' } });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      if (redirects <= 0) throw new FetchBlocked('Too many redirects');
      return rawFetch(new URL(res.headers.get('location')!, u).href, timeoutMs, redirects - 1);
    }
    const reader = res.body?.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    if (reader) {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > MAX_BYTES) { ctl.abort(); break; }
        chunks.push(value);
      }
    }
    return { status: res.status, text: Buffer.concat(chunks).toString('utf8'), finalUrl: u.href, contentType: res.headers.get('content-type') || '' };
  } finally {
    clearTimeout(t);
  }
}

/** Test mode only: canned pages keyed by URL (with or without a trailing slash). */
export const webMock = { pages: {} as Record<string, string>, reset() { this.pages = {}; } };

export interface PageText { url: string; title: string; description: string; text: string; links: string[]; emails: string[]; phones: string[]; linkedin: string[] }

/** Fetch one page after the robots.txt check; returns readable text and same-site links. */
export async function fetchPage(url: string): Promise<PageText> {
  if (env.providerMode === 'mock') {
    const html = webMock.pages[url] ?? webMock.pages[url.replace(/\/$/, '')] ?? webMock.pages[`${url}/`];
    if (html === undefined) throw new FetchBlocked('Not available in test mode');
    return extract(html, url);
  }
  const u = await assertPublicUrl(url);
  if (!(await robotsAllowed(u))) throw new FetchBlocked(`robots.txt does not allow fetching ${u.pathname}`);
  const r = await rawFetch(u.href, 12_000);
  if (r.status >= 400) throw new Error(`The page returned HTTP ${r.status}`);
  if (!/html|text\/plain/.test(r.contentType)) throw new Error('Not an HTML page');
  return extract(r.text, r.finalUrl);
}

export function extract(html: string, baseUrl: string): PageText {
  const title = decode((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '').trim()).slice(0, 200);
  const description = decode(html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i)?.[1] || html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']*)["']/i)?.[1] || '').slice(0, 400);
  const base = new URL(baseUrl);
  const links = [...html.matchAll(/<a[^>]+href=["']([^"'#]+)["']/gi)].map((m) => { try { return new URL(m[1], base).href; } catch { return null; } })
    .filter((h): h is string => !!h && new URL(h).hostname === base.hostname);
  const emailsFromLinks = [...html.matchAll(/href=["']mailto:([^"'?]+)/gi)].map((m) => decodeURIComponent(m[1]).toLowerCase());
  const body = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ').replace(/<(br|p|div|li|h[1-6]|section|tr)[^>]*>/gi, '\n').replace(/<[^>]+>/g, ' ');
  const text = decode(body).replace(/[ \t\u00a0]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim().slice(0, 20_000);
  const emailsInText = [...text.matchAll(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi)].map((m) => m[0].toLowerCase());
  // Numbers the site marks as callable come first; they are the most reliable.
  const telLinks = [...html.matchAll(/href=["']tel:([^"'?]+)/gi)].map((m) => { try { return decodeURIComponent(m[1]).trim(); } catch { return m[1].trim(); } });
  const phones = [...telLinks, ...text.matchAll(/(?:\+?\d[\d\s().-]{8,}\d)/g)].map((m) => typeof m === 'string' ? m : m[0].trim()).filter((p) => p.replace(/\D/g, '').length >= 10).slice(0, 8);
  const emails = [...new Set([...emailsFromLinks, ...emailsInText])].filter((e) => !/\.(png|jpe?g|gif|webp|svg)$/.test(e) && !e.includes('example.')).slice(0, 10);
  // Profile and company links the site itself shows. They are recorded, never opened.
  const linkedin = [...new Set([...html.matchAll(/href=["'](https?:\/\/(?:[a-z]+\.)?linkedin\.com\/(?:in|company)\/[^"'?#]+)/gi)].map((m) => m[1]))].slice(0, 10);
  return { url: baseUrl, title, description, text, links: [...new Set(links)].slice(0, 200), emails, phones: [...new Set(phones)], linkedin };
}

function decode(s: string) {
  return s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

/** Most useful same-site pages for understanding a business. */
export function pickInformativeLinks(links: string[], limit = 4) {
  const score = (l: string) => {
    const p = new URL(l).pathname.toLowerCase();
    if (p === '/' || /\.(pdf|jpg|png|zip)$/.test(p) || /(login|cart|privacy|terms|cookie|blog\/.+\/.+)/.test(p)) return -1;
    let s = 0;
    if (/about|company|who-we-are/.test(p)) s += 5;
    if (/service|solution|product|what-we-do|offering|treatment|specialit|course|program/.test(p)) s += 4;
    if (/industr|client|case|portfolio/.test(p)) s += 2;
    if (/contact/.test(p)) s += 3;
    return s - p.split('/').length * 0.2;
  };
  return [...new Set(links.map((l) => l.split('?')[0]))].map((l) => ({ l, s: score(l) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, limit).map((x) => x.l);
}
