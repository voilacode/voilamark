/**
 * Founders and decision makers of a company, from public information only:
 *  - public search results that point to a LinkedIn profile (the result's own title and snippet;
 *    LinkedIn itself is never opened or scraped)
 *  - the company's own website (profile links and addresses it publishes)
 * Nothing is guessed: a result counts only when it names the company and a leadership role together.
 */
import { registrableDomain } from './verify.js';

export interface Person { name: string; title: string; url: string; source: 'search' | 'website'; sourceUrl: string; email?: string; emailSourceUrl?: string; emailStatus?: string }
export interface PeopleInfo { status?: 'SEARCHING' | 'DONE' | 'FAILED'; items: Person[]; companyUrl?: string | null; error?: string | null; requestedAt?: string; searchedAt?: string }

const ROLES: Array<[RegExp, number]> = [
  [/\b(co-?\s?founder|founder|founding partner)\b/i, 0],
  [/\b(ceo|chief executive|(?<!product )owner|proprietor|managing director|managing partner)\b/i, 1],
  [/\b(chairman|chairperson|(?<!vice[- ])president|chief [a-z]+ officer|cto|coo)\b/i, 2],
  [/\bdirector\b(?! of)/i, 3],
];
const PAST = /\b(ex|former|formerly|previously|past|retired)\b[- ]?/i;

const norm = (s: string) => s.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
/** The company name without its legal ending, so "Acme Logistics Pvt Ltd" matches "Acme Logistics". */
export const coreName = (s: string) => norm(s).replace(/\b(pvt|private|ltd|limited|llp|inc|llc|corp|corporation)\b/g, ' ').replace(/\s+/g, ' ').trim();

export function roleRank(text: string): number | null {
  const hit = ROLES.find(([re]) => re.test(text));
  return hit ? hit[1] : null;
}

export const linkedinPath = (url: string, kind: 'in' | 'company'): string | null => {
  try {
    const u = new URL(url);
    if (registrableDomain(u.hostname) !== 'linkedin.com') return null;
    const m = u.pathname.match(kind === 'in' ? /^\/in\/([^/]+)/ : /^\/company\/([^/]+)/);
    return m ? `https://www.linkedin.com/${kind}/${m[1]}` : null;
  } catch { return null; }
};

export const peopleQuery = (company: string, location?: string | null) =>
  `site:linkedin.com/in "${company.replace(/"/g, '').slice(0, 100)}" (founder OR "co-founder" OR CEO OR owner OR "managing director")${location ? ` ${location.split(',')[0].slice(0, 40)}` : ''}`;

/** Reads people from search results. Someone who only once worked there, or leads another company, is left out. */
export function peopleFromResults(company: string, results: Array<{ title: string; link: string; snippet: string }>): Person[] {
  const core = coreName(company);
  if (core.length < 3) return [];
  const names = (s: string) => ` ${norm(s)} `.includes(` ${core} `);
  const found: Array<Person & { rank: number }> = [];
  for (const r of results) {
    const url = linkedinPath(r.link, 'in');
    if (!url || found.some((f) => f.url === url)) continue;
    const parts = r.title.replace(/\s*[|\-–—]\s*LinkedIn.*$/i, '').split(/\s+[-–—|]\s+/).map((x) => x.trim()).filter(Boolean);
    const name = (parts[0] ?? '').replace(/,.*$/, '').trim();
    if (!/^[\p{L}\p{M}.'’ ()-]{3,80}$/u.test(name) || name.split(/\s+/).length > 6) continue;
    const headline = parts.slice(1).join(' - ');
    // The role and the company must stand together: in the headline, or in one sentence of the snippet.
    const claims = [headline, ...r.snippet.split(/[.·•|;\n]+/)].map((x) => x.trim());
    const claim = claims.find((x) => names(x) && roleRank(x) !== null && !PAST.test(x));
    if (!claim) continue;
    found.push({ name, title: (claim === headline ? headline : claim).slice(0, 120), url, source: 'search', sourceUrl: r.link, rank: roleRank(claim)! });
  }
  return found.sort((a, b) => a.rank - b.rank).slice(0, 3).map(({ rank: _rank, ...p }) => p);
}

/** True when a published address clearly carries this person's name (ravi@, ravi.kumar@, rkumar@). */
export function emailBelongsTo(email: string, name: string): boolean {
  const local = email.split('@')[0].toLowerCase();
  const w = norm(name).split(' ').filter((x) => x.length > 2);
  if (!w.length) return false;
  const first = w[0]; const last = w[w.length - 1];
  const tokens = local.split(/[._-]+/);
  return tokens.includes(first) || (last !== first && (tokens.includes(last) || local === first + last || local === first[0] + last || local === first + last[0]));
}

export const teamLinks = (links: string[], limit = 3) =>
  [...new Set(links.map((l) => l.split('?')[0]))].filter((l) => /(team|leader|about|management|founder|people|contact)/i.test(new URL(l).pathname) && !/\.(pdf|jpe?g|png|zip)$/i.test(l)).slice(0, limit);

/** Adds LinkedIn links the company shows on its own site; keeps what a search found earlier. */
export function mergeWebsiteLinks(old: PeopleInfo | undefined, linkedin: string[], pageUrl: string): PeopleInfo {
  const items = [...(old?.items ?? [])];
  for (const l of linkedin) {
    const url = linkedinPath(l, 'in');
    if (url && items.length < 5 && !items.some((x) => x.url === url)) items.push({ name: '', title: '', url, source: 'website', sourceUrl: pageUrl });
  }
  return { ...old, items, companyUrl: old?.companyUrl ?? linkedin.map((l) => linkedinPath(l, 'company')).find(Boolean) ?? null };
}
