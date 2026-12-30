import { describe, it, expect, beforeAll } from 'vitest';
import { resetDb, makeUser, makeCustomer, assign, signIn, enableProviders } from './helpers.js';
import { db } from '../src/api/lib/core.js';
import { drain } from '../src/api/jobs/runner.js';
import { serperMock, linkedinActivityDate } from '../src/api/lib/providers/serper.js';
import { webMock, extract } from '../src/api/lib/web-fetch.js';
import { businessPhone } from '../src/api/lib/verify.js';
import { asUnavailable, ProviderUnavailable } from '../src/api/lib/providers/openai.js';
import { emailBelongsTo, peopleFromResults } from '../src/api/lib/people.js';

let emp: Awaited<ReturnType<typeof signIn>>;
let customerId: string;
const POST = 'https://www.linkedin.com/posts/ravi-k_looking-for-clinic-software-activity-7280000000000000000-abcd';

beforeAll(async () => {
  await resetDb();
  await enableProviders();
  const c = await makeCustomer('Anupam Software');
  customerId = c.id;
  const e = await makeUser('EMPLOYEE', 'emp@t.test');
  await assign(c.id, e.id);
  emp = await signIn('emp@t.test');
  serperMock.results = () => [
    { title: 'Lotus Multispeciality Clinic - Hyderabad', link: 'https://lotusclinic.test/', snippet: 'Lotus Clinic, Banjara Hills. We are looking for a practice management system to replace paper records.' },
    { title: 'Acme Softworks - We offer clinic software development', link: 'https://acmesoftworks.test/clinic-software', snippet: 'We offer custom clinic software and our services include EMR.' },
    { title: 'Ravi K on LinkedIn: Looking for clinic management software', link: POST, snippet: 'Looking for clinic management software for our 3 branches. Recommendations welcome.' },
    { title: 'Encrypted result', link: 'https://www.google.com/goto?url=abc', snippet: 'no source' },
    { title: 'Receptionist job - Indeed', link: 'https://in.indeed.com/viewjob?jk=1', snippet: 'Hiring clinic receptionist' },
  ];
  webMock.pages['https://lotusclinic.test/'] = '<html><head><title>Lotus Multispeciality Clinic | Hyderabad</title></head><body><p>Lotus Multispeciality Clinic, Banjara Hills. We are looking for a practice management system to replace paper records.</p><p>We have 120 employees.</p><a href="mailto:admin@lotusclinic.test">Email us</a><a href="tel:+914012345678">Call</a></body></html>';
  webMock.pages['https://lotusclinic.test'] = webMock.pages['https://lotusclinic.test/'];
  webMock.pages['https://acmesoftworks.test/clinic-software'] = '<html><head><title>Acme Softworks</title></head><body>We offer clinic software. sales@acmesoftworks.test</body></html>';
});

describe('Acceptance test 5: discovery retrieves results, verifies them, creates prospects without fabrication', () => {
  let searchId: string;
  it('runs a requirement search and stores only referenceable results', async () => {
    const r = await emp.post('/api/discovery/searches').send({ customerId, mode: 'REQUIREMENT', brief: 'Clinics in Hyderabad that need practice management software', filters: { location: 'Hyderabad', exclusions: ['indeed'], maxQueries: 2 } });
    expect(r.status).toBe(202);
    searchId = r.body.search.id;
    await drain(undefined, 100);
    const s = await emp.get(`/api/discovery/searches/${searchId}`);
    expect(s.body.search.status).toBe('SUCCEEDED');
    expect(s.body.search.queries.length).toBe(2);
    const urls = s.body.results.map((x: any) => x.url);
    expect(urls).not.toContain('https://www.google.com/goto?url=abc');
    expect(urls.some((u: string) => u.includes('indeed'))).toBe(false);
    expect(new Set(urls).size).toBe(urls.length);
  });

  it('verifies the buyer with an email published on its own website, with the source page recorded', async () => {
    const p = await (await db()).prospect.findFirstOrThrow({ where: { customerId, domain: 'lotusclinic.test' } });
    expect(p.status).toBe('VERIFIED');
    expect(p.email).toBe('admin@lotusclinic.test');
    expect(p.emailSourceUrl).toContain('lotusclinic.test');
    expect(p.emailStatus).toBe('VALID');
    expect(p.fitScore).toBeGreaterThan(0);
    expect(p.intentScore).toBeGreaterThan(0);
    expect(p.confidenceScore).toBeGreaterThanOrEqual(60);
    expect((p.verification as any).identity.ok).toBe(true);
  });

  it('keeps the phone number, services and stated size, with the page where the number was found', async () => {
    const p = await (await db()).prospect.findFirstOrThrow({ where: { customerId, domain: 'lotusclinic.test' } });
    expect(p.phone).toBe('+914012345678');
    const profile = (p.verification as any).profile;
    expect(profile.phoneSourceUrl).toContain('lotusclinic.test');
    expect(profile.services).toEqual(['Test service']);
    expect(profile.size).toBe('120 employees');
  });

  it('verify again runs a fresh check instead of failing on the settled one', async () => {
    const d = await db();
    const p = await d.prospect.findFirstOrThrow({ where: { customerId, domain: 'lotusclinic.test' } });
    await d.prospect.update({ where: { id: p.id }, data: { phone: null } });
    expect((await emp.post(`/api/discovery/prospects/${p.id}/reverify`)).status).toBe(202);
    await drain(undefined, 100);
    expect((await d.prospect.findUniqueOrThrow({ where: { id: p.id } })).phone).toBe('+914012345678');
    expect(await d.discoveryResult.count({ where: { customerId, prospectId: null } })).toBe(0);
  });

  it('reads phone numbers and skips dates, registration numbers and repeated digits', () => {
    expect(businessPhone(['2019 - 2024 1234', '0000000000', '27 1234 5678 9012 345', '98480 22338'])).toBe('98480 22338');
    expect(businessPhone(['12345678901234'])).toBeNull();
    expect(businessPhone(['040 2345 6789'])).toBe('040 2345 6789');
    expect(extract('<a href="tel:1800%20123%204567">x</a>', 'https://a.test/').phones).toEqual(['1800 123 4567']);
  });

  it('rejects sellers and keeps LinkedIn posts in the verification queue (no scraping, no invented contacts)', async () => {
    const d = await db();
    const vendor = await d.prospect.findFirstOrThrow({ where: { customerId, domain: 'acmesoftworks.test' } });
    expect(vendor.status).toBe('REJECTED');
    const li = await d.prospect.findFirstOrThrow({ where: { customerId, dedupeKey: { contains: 'linkedin.com/posts' } } });
    expect(li.status).toBe('NEEDS_VERIFICATION');
    expect(li.email).toBeNull();
    const res = await d.discoveryResult.findFirstOrThrow({ where: { url: POST } });
    expect(res.dateSource).toBe('linkedin-activity-id');
    expect(res.publishedAt?.toISOString()).toBe(linkedinActivityDate(POST)!.toISOString());
  });

  it('bills one search per query and never twice on a retried job', async () => {
    const d = await db();
    const before = await d.usageLedger.count({ where: { customerId, kind: 'SEARCH' } });
    expect(before).toBe(2);
    await d.discoverySearch.update({ where: { id: searchId }, data: { status: 'RUNNING' } });
    await d.job.updateMany({ where: { type: 'discovery.run' }, data: { status: 'QUEUED', runAt: new Date() } });
    await drain(undefined, 100);
    expect(await d.usageLedger.count({ where: { customerId, kind: 'SEARCH' } })).toBe(2);
  });

  it('running the same search again creates no duplicate prospects', async () => {
    const d = await db();
    const n = await d.prospect.count({ where: { customerId } });
    await emp.post('/api/discovery/searches').send({ customerId, mode: 'REQUIREMENT', brief: 'Clinics in Hyderabad that need practice management software', filters: { maxQueries: 1, exclusions: ['indeed'] } });
    await drain(undefined, 100);
    expect(await d.prospect.count({ where: { customerId } })).toBe(n);
    const first = await d.discoverySearch.findUniqueOrThrow({ where: { id: searchId } });
    expect(first.resultCount).toBeGreaterThan(0);
  });

  it('a person can add a contact only with its public source, and verify the prospect', async () => {
    const d = await db();
    const li = await d.prospect.findFirstOrThrow({ where: { customerId, status: 'NEEDS_VERIFICATION' } });
    expect((await emp.patch(`/api/discovery/prospects/${li.id}`).send({ email: 'ravi@ravihealth.test' })).status).toBe(400);
    const ok = await emp.patch(`/api/discovery/prospects/${li.id}`).send({ email: 'ravi@ravihealth.test', emailSourceUrl: 'https://ravihealth.test/contact', companyName: 'Ravi Health', website: 'https://ravihealth.test', status: 'VERIFIED' });
    expect(ok.status).toBe(200);
    expect(ok.body.prospect.status).toBe('VERIFIED');
  });

  it('treats an empty OpenAI balance as unavailable, and passes other errors through', () => {
    const quota = Object.assign(new Error('429 You have no credits remaining.'), { status: 429 });
    const busy = Object.assign(new Error('429 Rate limit reached'), { status: 429 });
    expect(() => asUnavailable(quota)).toThrow(ProviderUnavailable);
    expect(() => asUnavailable(busy)).toThrow(busy);
  });

  it('reads founders only when the public result names the role and this company together', () => {
    const at = (title: string, snippet = '', slug = title.slice(0, 5).trim()) => ({ title, snippet, link: `https://in.linkedin.com/in/${slug}?trk=x` });
    const got = peopleFromResults('Acme Logistics Pvt Ltd', [
      at('Meena Shah - Director - Acme Logistics | LinkedIn', '', 'meena'),
      at('Ravi Kumar - Founder & CEO - Acme Logistics | LinkedIn', '', 'ravi'),
      at('Old Boss - Former CEO at Acme Logistics | LinkedIn', '', 'old'),
      at('Other Person - Founder at Zed Foods | LinkedIn', 'Experience: Acme Logistics. Education: JNTU', 'other'),
      at('Po Person - Product Owner - Acme Logistics | LinkedIn', '', 'po'),
      at('Sita Rao | LinkedIn', 'Co-Founder at Acme Logistics · Hyderabad', 'sita'),
      { title: 'Acme Logistics founder story', snippet: 'Founder of Acme Logistics', link: 'https://news.test/acme' },
    ]);
    expect(got.map((x) => x.name)).toEqual(['Ravi Kumar', 'Sita Rao', 'Meena Shah']);
    expect(got[0].url).toBe('https://www.linkedin.com/in/ravi');
    expect(emailBelongsTo('ravi.kumar@acme.test', 'Ravi Kumar')).toBe(true);
    expect(emailBelongsTo('info@acme.test', 'Ravi Kumar')).toBe(false);
  });

  it('finds the founder of a lead with one billed search, and an email only from the company website', async () => {
    const d = await db();
    const p = await d.prospect.findFirstOrThrow({ where: { customerId, domain: 'lotusclinic.test' } });
    const old = serperMock.results; const page = webMock.pages['https://lotusclinic.test'];
    serperMock.results = () => [{ title: `Asha Reddy - Founder - ${p.companyName} | LinkedIn`, link: 'https://www.linkedin.com/in/asha-reddy', snippet: '' }];
    webMock.pages['https://lotusclinic.test'] = webMock.pages['https://lotusclinic.test/'] = page.replace('</body>', '<a href="https://www.linkedin.com/company/lotus-clinic/">in</a><a href="/our-team">Team</a></body>');
    webMock.pages['https://lotusclinic.test/our-team'] = '<title>Team</title><p>Dr Asha Reddy asha@lotusclinic.test</p>';
    const spent = await d.usageLedger.count({ where: { customerId, kind: 'SEARCH' } });
    expect((await emp.post('/api/discovery/prospects/find-people').send({ ids: [p.id] })).status).toBe(202);
    expect((await emp.post('/api/discovery/prospects/find-people').send({ ids: [p.id] })).status).toBe(400); // already searching
    await drain(undefined, 100);
    const after = await d.prospect.findUniqueOrThrow({ where: { id: p.id } });
    const people = (after.verification as any).people;
    expect(people.status).toBe('DONE');
    expect(people.items[0]).toMatchObject({ name: 'Asha Reddy', url: 'https://www.linkedin.com/in/asha-reddy', email: 'asha@lotusclinic.test', emailSourceUrl: 'https://lotusclinic.test/our-team' });
    expect(people.companyUrl).toBe('https://www.linkedin.com/company/lotus-clinic');
    expect(after.email).toBe(p.email); // the lead's own contact is untouched
    expect((after.verification as any).identity.ok).toBe(true);
    expect(await d.usageLedger.count({ where: { customerId, kind: 'SEARCH' } })).toBe(spent + 1);
    await emp.post(`/api/discovery/prospects/${p.id}/reverify`); // verifying again keeps the founder
    await drain(undefined, 100);
    expect(((await d.prospect.findUniqueOrThrow({ where: { id: p.id } })).verification as any).people.items[0].name).toBe('Asha Reddy');
    serperMock.results = old;
  });

  it('stops at the monthly search limit', async () => {
    const d = await db();
    await d.customer.update({ where: { id: customerId }, data: { monthlySearchLimit: 3 } });
    const r = await emp.post('/api/discovery/searches').send({ customerId, mode: 'GENERAL', brief: 'Hospitals in Pune', filters: { maxQueries: 2 } });
    await drain(undefined, 100);
    const s = await d.discoverySearch.findUniqueOrThrow({ where: { id: r.body.search.id } });
    expect(s.status).toBe('BLOCKED');
    expect(s.error).toMatch(/limit/);
  });

  it('schedules need Super Admin approval before they run', async () => {
    const r = await emp.post('/api/discovery/schedules').send({ customerId, mode: 'REQUIREMENT', brief: 'Clinics needing software', cadence: 'WEEKLY' });
    expect(r.body.schedule.enabled).toBe(false);
    expect((await emp.post(`/api/discovery/schedules/${r.body.schedule.id}/approve`).send({ enabled: true })).status).toBe(403);
  });
});
