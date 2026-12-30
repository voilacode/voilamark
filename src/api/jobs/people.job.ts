/** Finds founders and decision makers for one lead. One metered search per run, asked for by a person. */
import type { Job } from '@prisma/client';
import { db, audit } from '../lib/core.js';
import { PermanentError } from '../lib/queue.js';
import { search } from '../lib/providers/serper.js';
import { ProviderUnavailable } from '../lib/providers/openai.js';
import { BudgetError } from '../lib/usage.js';
import { fetchPage } from '../lib/web-fetch.js';
import { checkEmail, registrableDomain } from '../lib/verify.js';
import { isSuppressed } from '../lib/unsubscribe.js';
import { emailBelongsTo, mergeWebsiteLinks, peopleFromResults, peopleQuery, teamLinks, type PeopleInfo } from '../lib/people.js';

export async function findPeople(job: Job) {
  const { prospectId, run, userId } = job.payload as { prospectId: string; run: string; userId?: string };
  const d = await db();
  const p = await d.prospect.findUniqueOrThrow({ where: { id: prospectId } });
  // Read again before writing, so a verification running at the same time is not overwritten.
  const save = async (change: (old: PeopleInfo) => PeopleInfo) => {
    const now = await d.prospect.findUniqueOrThrow({ where: { id: p.id } });
    const v = (now.verification as any) ?? {};
    await d.prospect.update({ where: { id: p.id }, data: { verification: { ...v, people: change(v.people ?? { items: [] }) } as any } });
  };
  try {
    let results: Awaited<ReturnType<typeof search>> = [];
    try {
      results = await search({ customerId: p.customerId, query: peopleQuery(p.companyName!), idempotencyKey: `people:${p.id}:${run}`, createdById: userId, refId: p.id });
    } catch (e: any) { if (e?.message !== 'ALREADY_DONE') throw e; }
    const people = peopleFromResults(p.companyName!, results);

    // The company's own pages: profile links, and addresses that carry the person's name.
    let info: PeopleInfo = { items: people };
    const emails: Array<{ email: string; url: string }> = [];
    if (p.website && (p.verification as any)?.identity?.ok) {
      try {
        const home = await fetchPage(p.website);
        const pages = [home];
        for (const l of teamLinks(home.links)) { try { pages.push(await fetchPage(l)); } catch { /* skip */ } }
        for (const pg of pages) {
          info = mergeWebsiteLinks(info, pg.linkedin, pg.url);
          emails.push(...pg.emails.map((email) => ({ email, url: pg.url })));
        }
      } catch { /* website not readable: the search result is still useful */ }
    }
    for (const person of info.items) {
      const hit = person.name ? emails.find((e) => registrableDomain(e.email.split('@')[1]) === p.domain && emailBelongsTo(e.email, person.name)) : undefined;
      if (!hit || await isSuppressed(p.customerId, hit.email)) continue;
      const chk = await checkEmail(hit.email, p.domain);
      if (chk.status !== 'INVALID') Object.assign(person, { email: hit.email, emailSourceUrl: hit.url, emailStatus: chk.status });
    }
    await save((old) => ({
      status: 'DONE', error: null, requestedAt: old.requestedAt, searchedAt: new Date().toISOString(), companyUrl: info.companyUrl ?? old.companyUrl ?? null,
      items: [...info.items, ...old.items.filter((o) => !info.items.some((n) => n.url === o.url))].slice(0, 5),
    }));
    await audit(null, 'prospect.people_found', { customerId: p.customerId, entityType: 'prospect', entityId: p.id, meta: { people: people.length } });
  } catch (e: any) {
    await save((old) => ({ ...old, status: 'FAILED', error: String(e?.message || e).slice(0, 200) }));
    if (e instanceof BudgetError || e instanceof ProviderUnavailable) throw new PermanentError(e.message);
    throw e;
  }
}
