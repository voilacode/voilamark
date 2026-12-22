/**
 * Serper (Google Search API) adapter: the initial permitted discovery provider.
 * Only publicly indexed results are used; nothing is scraped from LinkedIn. Each query is one
 * metered call with its own ledger row, so retries and parallel runs are billed exactly once.
 *
 * Lessons applied from the previous app:
 *  - Google sometimes returns encrypted google.com/goto redirect links with no original URL or
 *    date; those results are dropped because their source cannot be referenced.
 *  - A LinkedIn post's date is derived from the activity id in its URL (id >> 22 = ms since epoch).
 *  - Date filters are applied only to requirement searches; they would hide company homepages.
 */
import { env } from '../env.js';
import { getSetting } from '../settings.js';
import { metered, recordCall } from '../usage.js';
import { ProviderUnavailable } from './openai.js';

export interface SearchResult { title: string; link: string; snippet: string; date: string | null; position: number; dateSource: 'provider' | 'linkedin-activity-id' | 'none'; publishedAt: Date | null }

export const serperMock = {
  results: null as null | ((q: string) => Array<{ title: string; link: string; snippet: string; date?: string }>),
  calls: [] as string[],
  reset() { this.results = null; this.calls = []; },
};

export function linkedinActivityDate(url: string): Date | null {
  const m = url.match(/activity[-:](\d{16,20})/) || url.match(/urn:li:(?:share|ugcPost|activity):(\d{16,20})/);
  if (!m) return null;
  try {
    const ms = Number(BigInt(m[1]) >> 22n);
    const d = new Date(ms);
    return d.getFullYear() > 2010 && d.getTime() < Date.now() + 86400_000 ? d : null;
  } catch { return null; }
}

function parseDate(s?: string): Date | null {
  if (!s) return null;
  const rel = s.match(/(\d+)\s+(minute|hour|day|week|month|year)s?\s+ago/i);
  if (rel) {
    const n = Number(rel[1]); const unit = rel[2].toLowerCase();
    const ms = { minute: 6e4, hour: 3.6e6, day: 8.64e7, week: 6.048e8, month: 2.592e9, year: 3.1536e10 }[unit as 'day']!;
    return new Date(Date.now() - n * ms);
  }
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d;
}

export async function search(o: { customerId: string; query: string; idempotencyKey: string; freshnessDays?: number | null; country?: string; num?: number; createdById?: string | null; refId?: string }): Promise<SearchResult[]> {
  const credits = (await getSetting('credits')).search;
  const price = (await getSetting('pricing')).serperPerQuery;
  return metered({ customerId: o.customerId, kind: 'SEARCH', provider: 'serper', estMicroUsd: Math.round(price * 1e6), credits, units: 1, idempotencyKey: o.idempotencyKey, refType: 'DISCOVERY', refId: o.refId, createdById: o.createdById }, async (ledgerId) => {
    let raw: Array<{ title: string; link: string; snippet: string; date?: string; position?: number }>;
    if (env.providerMode === 'mock') {
      serperMock.calls.push(o.query);
      raw = serperMock.results ? serperMock.results(o.query) : [];
      await recordCall(ledgerId, { costMicroUsd: 0 });
    } else {
      if (!env.serperKey) throw new ProviderUnavailable('Serper is not configured (SERPER_API_KEY is missing).');
      const tbs = o.freshnessDays ? (o.freshnessDays <= 1 ? 'qdr:d' : o.freshnessDays <= 7 ? 'qdr:w' : o.freshnessDays <= 31 ? 'qdr:m' : 'qdr:y') : undefined;
      const res = await fetch('https://google.serper.dev/search', {
        method: 'POST',
        headers: { 'X-API-KEY': env.serperKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ q: o.query, num: o.num ?? 10, gl: o.country ?? 'in', ...(tbs ? { tbs } : {}) }),
        signal: AbortSignal.timeout(20_000),
      });
      await recordCall(ledgerId, { costMicroUsd: price * 1e6 });
      if (res.status === 401 || res.status === 403) throw new ProviderUnavailable('Serper rejected the API key.');
      if (!res.ok) throw new Error(`Serper returned HTTP ${res.status}`);
      const j: any = await res.json();
      raw = j.organic ?? [];
    }
    return raw
      .filter((r) => r.link && !/^https?:\/\/(www\.)?google\.[a-z.]+\//.test(r.link))
      .map((r, i) => {
        const fromId = /linkedin\.com/.test(r.link) ? linkedinActivityDate(r.link) : null;
        const provider = parseDate(r.date);
        return { title: r.title ?? '', link: r.link, snippet: r.snippet ?? '', date: r.date ?? null, position: r.position ?? i + 1, publishedAt: fromId ?? provider, dateSource: fromId ? 'linkedin-activity-id' as const : provider ? 'provider' as const : 'none' as const };
      });
  });
}

export async function serperStatus() {
  const p = (await getSetting('providers')).serper;
  return { configured: !!env.serperKey || env.providerMode === 'mock', approved: p.enabled, budgetUsd: p.monthlyBudgetUsd };
}
