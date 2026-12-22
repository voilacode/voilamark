/**
 * Visual QA: captures every major screen at 1440, 1280, 1024, 768 and 390 px in light mode, and at
 * 1440 and 390 px in dark mode, using the locally installed Google Chrome (no browser download).
 * Also records console errors and horizontal overflow per page into docs/screenshots/report.json.
 *
 *   BASE=http://localhost:5192 node scripts/screenshots.mjs
 * Requires the dev servers and the demo seed (npm run db:seed -- --demo). Development only.
 */
import { chromium } from 'playwright';
import fs from 'node:fs/promises';
import path from 'node:path';

const BASE = process.env.BASE || 'http://localhost:5192';
const OUT = path.resolve('docs/screenshots');
const WIDTHS = [1440, 1280, 1024, 768, 390];
const HEIGHT = { 1440: 900, 1280: 800, 1024: 768, 768: 1024, 390: 844 };

const STAFF = { email: 'admin@voilamark.test', password: 'VoilaMark-Admin-2026' };
const CUSTOMER = { email: 'kavya@sunrise-clinic.test', password: 'Sunrise-Demo-2026' };

const states = new Map();
/** Signs in once per role and reuses the session cookie (the login endpoint is rate limited). */
async function stateFor(browser, who) {
  if (!who) return undefined;
  if (!states.has(who.email)) {
    const ctx = await browser.newContext();
    const r = await ctx.request.post(`${BASE}/api/auth/login`, { headers: { 'x-vm-request': '1' }, data: who });
    if (!r.ok()) throw new Error(`login failed for ${who.email}: ${r.status()}`);
    states.set(who.email, await ctx.storageState());
    await ctx.close();
  }
  return states.get(who.email);
}
const j = async (context, url) => (await context.request.get(`${BASE}/api${url}`)).json();

async function pages(context) {
  const { customers } = await j(context, '/customers');
  const by = (n) => customers.find((c) => c.name.startsWith(n));
  const sun = by('Sunrise'); const nw = by('Northwind'); const bp = by('Brightpath');
  const content = (await j(context, `/content?customerId=${sun.id}`)).items;
  const post = content.find((x) => x.status === 'SCHEDULED') ?? content[0];
  const designs = (await j(context, `/designs?customerId=${sun.id}`)).designs;
  const camp = (await j(context, `/campaigns?customerId=${nw.id}`)).campaigns[0];
  const leads = (await j(context, `/leads?customerId=${sun.id}`)).leads;
  const meeting = leads.find((l) => l.stage === 'MEETING') ?? leads[0];
  const threads = (await j(context, `/inbox/threads?customerId=${sun.id}`)).threads;
  const list = [
    ['agency-dashboard', '/dashboard'],
    ['agency-customers', '/customers'],
    ['agency-customer-brand', `/customers/${sun.id}?tab=brand`],
    ['agency-enrollment-step3', `/customers/enroll?id=${bp.id}`],
    ['marketing-create', `/marketing?customer=${sun.id}&create=1`],
    ['marketing-content', `/marketing?customer=${sun.id}&tab=library`],
    ['marketing-calendar', `/marketing?customer=${sun.id}&tab=calendar`],
    ['marketing-approvals', `/marketing?tab=approvals`],
    ['marketing-forms', `/marketing?customer=${sun.id}&tab=forms`],
    ['marketing-assets', `/marketing?customer=${sun.id}&tab=assets`],
    ['post-studio', `/marketing/post/${post.id}?customer=${sun.id}`],
    ...(designs[0] ? [['creative-editor', `/marketing/design/${designs[0].id}?customer=${sun.id}`]] : []),
    ['lead-finder', `/lead-finder?customer=${nw.id}`],
    ['lead-finder-queue', `/lead-finder?customer=${nw.id}&tab=queue`],
    ['campaigns', `/campaigns`],
    ['campaign-builder-template', `/campaigns/${camp.id}?customer=${nw.id}&step=3`],
    ['campaign-builder-approve', `/campaigns/${camp.id}?customer=${nw.id}&step=5`],
    ['inbox', `/inbox?customer=${sun.id}&thread=${threads[0].id}`],
    ['crm-pipeline', `/crm?customer=${sun.id}&view=pipeline`],
    ['crm-leads', `/crm?customer=${sun.id}&view=leads`],
    ['crm-lead-drawer', `/crm?customer=${sun.id}&view=leads&lead=${meeting.id}`],
    ['reports', `/reports?customer=${sun.id}`],
    ['settings-integrations', `/settings?tab=integrations`],
    ['settings-team', `/settings?tab=team`],
  ];
  return list;
}

const CUSTOMER_PAGES = [
  ['portal-overview', '/portal'], ['portal-content', '/portal/content'], ['portal-leads', '/portal/leads?tab=all'],
  ['portal-inbox', '/portal/inbox'], ['portal-pipeline', '/portal/pipeline'], ['portal-reports', '/portal/reports'],
];
const PUBLIC_PAGES = [['landing', '/'], ['login', '/login'], ['public-form', `/f/${process.env.FORM_SLUG || 'zk35t3en50'}`]];

async function shoot(browser, who, list, mode, widths, report) {
  for (const w of widths) {
    const context = await browser.newContext({ viewport: { width: w, height: HEIGHT[w] }, deviceScaleFactor: 1, colorScheme: mode, storageState: await stateFor(browser, who) });
    await context.addInitScript((m) => { localStorage.setItem('vm-theme', JSON.stringify({ theme: 'voilamark', mode: m })); }, mode);
    const page = await context.newPage();
    const errors = [];
    let apiCalls = 0;
    page.on('request', (r) => { if (r.url().includes('/api/')) apiCalls++; });
    page.on('console', (m) => { if (m.type() === 'error' && !/WebSocket|favicon|401/.test(m.text())) errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(String(e)));
    for (const [name, url] of typeof list === 'function' ? await list(context) : list) {
      errors.length = 0;
      await page.goto(`${BASE}${url}`, { waitUntil: 'networkidle' }).catch(() => {});
      await page.waitForTimeout(400);
      apiCalls = 0;
      await page.waitForTimeout(1500);
      const idleCalls = apiCalls; // requests while the page should be idle: a high number means a render loop
      const overflow = await page.evaluate(() => {
        const d = document.documentElement;
        const main = document.getElementById('main');
        return Math.max(d.scrollWidth - d.clientWidth, main ? main.scrollWidth - main.clientWidth : 0);
      });
      const file = path.join(OUT, mode, String(w), `${name}.png`);
      await fs.mkdir(path.dirname(file), { recursive: true });
      await page.screenshot({ path: file, fullPage: false });
      report.push({ page: name, url, width: w, mode, overflowPx: overflow, idleApiCalls: idleCalls, consoleErrors: [...errors] });
      process.stdout.write('.');
    }
    await context.close();
  }
}

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const report = [];
try {
  for (const mode of ['light', 'dark']) {
    const widths = mode === 'light' ? WIDTHS : [1440, 390];
    await shoot(browser, null, PUBLIC_PAGES, mode, widths, report);
    await shoot(browser, STAFF, pages, mode, widths, report);
    await shoot(browser, CUSTOMER, CUSTOMER_PAGES, mode, widths, report);
  }
} finally {
  await browser.close();
}
await fs.writeFile(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
const problems = report.filter((r) => r.overflowPx > 2 || r.consoleErrors.length || r.idleApiCalls > 3);
console.log(`\n${report.length} screenshots · ${problems.length} with overflow or console errors`);
for (const p of problems) console.log(`- ${p.mode} ${p.width} ${p.page}: overflow ${p.overflowPx}px idle calls ${p.idleApiCalls} ${p.consoleErrors.slice(0, 2).join(' | ')}`);
