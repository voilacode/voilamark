/**
 * Demo workspace for local screenshots and walkthroughs (development database only).
 *
 * Everything here is synthetic and uses .test domains. To stay honest even in a demo, it creates
 * no connected accounts, no published posts and no sent emails: those only ever come from real
 * provider confirmations. Safe to re-run (skips when the demo already exists).
 *
 * Demo customer logins (development only):
 *   Sunrise Multispeciality Clinic   kavya@sunrise-clinic.test     Sunrise-Demo-2026
 *   Northwind Software Labs          ops@northwind-labs.test       Northwind-Demo-2026
 */
import type { PrismaClient } from '@prisma/client';
import bcrypt from 'bcrypt';
import sharp from 'sharp';
import crypto from 'node:crypto';

const DAY = 86400_000;
const at = (days: number, hour = 10, min = 0) => { const d = new Date(Date.now() + days * DAY); d.setHours(hour, min, 0, 0); return d; };

async function png(svg: string) { return sharp(Buffer.from(svg)).png().toBuffer(); }

async function store(customerId: string, kind: any, name: string, buf: Buffer, meta: any = {}) {
  const { saveAsset } = await import('../src/api/lib/assets.js');
  const m = await sharp(buf).metadata();
  return saveAsset({ customerId, kind, name, buffer: buf, mime: 'image/png', ext: 'png', width: m.width, height: m.height, source: kind === 'LOGO' ? 'UPLOAD' : 'RENDER', meta: { ...meta, demo: true } });
}

function logoSvg(name: string, color: string, mark: 'cross' | 'n' | 'roof' | 'book') {
  const shapes: Record<string, string> = {
    cross: `<rect x="22" y="8" width="16" height="44" rx="3" fill="${color}"/><rect x="8" y="22" width="44" height="16" rx="3" fill="${color}"/>`,
    n: `<rect x="6" y="6" width="48" height="48" rx="12" fill="${color}"/><path d="M19 42V18l22 24V18" stroke="#fff" stroke-width="6" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`,
    roof: `<path d="M6 32 30 10l24 22" stroke="${color}" stroke-width="7" fill="none" stroke-linecap="round" stroke-linejoin="round"/><rect x="16" y="32" width="28" height="20" rx="2" fill="${color}"/>`,
    book: `<path d="M8 14c8-4 16-4 22 2v34c-6-6-14-6-22-2z M52 14c-8-4-16-4-22 2v34c6-6 14-6 22-2z" fill="${color}"/>`,
  };
  const [a, ...rest] = name.split(' ');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="520" height="120" viewBox="0 0 520 120"><g transform="translate(6,30)">${shapes[mark]}</g><text x="84" y="72" font-family="Helvetica Neue, Helvetica, Arial" font-size="40" font-weight="700" fill="#172033">${a}</text><text x="${92 + a.length * 23}" y="72" font-family="Helvetica Neue, Helvetica, Arial" font-size="40" font-weight="400" fill="#4A5468">${rest.join(' ')}</text></svg>`;
}

/** A finished social graphic rendered at 1080×1080. */
function designSvg(o: { bg: string; panel?: string; accent: string; headline: string; sub: string; brand: string; layout: 'statement' | 'split' | 'band' }) {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const wrap = (s: string, n: number) => { const out: string[] = []; let line = ''; for (const w of s.split(' ')) { if ((line + ' ' + w).trim().length > n) { out.push(line.trim()); line = w; } else line += ' ' + w; } out.push(line.trim()); return out; };
  const head = (lines: string[], x: number, y: number, size: number, fill: string) => lines.map((l, i) => `<text x="${x}" y="${y + i * size * 1.12}" font-family="Helvetica Neue, Helvetica, Arial" font-weight="700" font-size="${size}" letter-spacing="-1.5" fill="${fill}">${esc(l)}</text>`).join('');
  const texture = `<g opacity="0.10">${Array.from({ length: 16 }, (_, i) => `<circle cx="${880 + (i % 4) * 40}" cy="${110 + Math.floor(i / 4) * 40}" r="6" fill="#fff"/>`).join('')}</g>`;
  if (o.layout === 'split') {
    const h = wrap(o.headline, 15);
    return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1080"><rect width="1080" height="1080" fill="${o.bg}"/><rect x="540" width="540" height="1080" fill="${o.panel}"/><circle cx="810" cy="540" r="210" fill="${o.accent}" opacity="0.9"/><circle cx="810" cy="540" r="120" fill="${o.bg}" opacity="0.35"/>${head(h, 64, 400, 66, '#fff')}<text x="64" y="${400 + h.length * 74 + 40}" font-family="Helvetica" font-size="28" fill="#DDE5F5">${esc(o.sub)}</text><rect x="64" y="940" width="300" height="64" rx="8" fill="${o.accent}"/><text x="88" y="982" font-family="Helvetica" font-weight="700" font-size="26" fill="#141C2C">Book a consultation</text><text x="64" y="110" font-family="Helvetica" font-weight="700" font-size="30" fill="#fff">${esc(o.brand)}</text></svg>`;
  }
  if (o.layout === 'band') {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1080"><rect width="1080" height="1080" fill="${o.panel}"/>${texture}<rect x="120" y="150" width="840" height="430" rx="24" fill="#fff" opacity="0.12"/><rect x="170" y="200" width="300" height="24" rx="12" fill="#fff" opacity="0.5"/><rect x="170" y="250" width="520" height="18" rx="9" fill="#fff" opacity="0.3"/><rect x="170" y="290" width="460" height="18" rx="9" fill="#fff" opacity="0.3"/><rect x="170" y="370" width="200" height="160" rx="12" fill="${o.accent}" opacity="0.85"/><rect x="400" y="410" width="200" height="120" rx="12" fill="#fff" opacity="0.4"/><rect x="630" y="330" width="200" height="200" rx="12" fill="#fff" opacity="0.25"/><rect y="720" width="1080" height="360" fill="${o.bg}"/>${head(wrap(o.headline, 26), 64, 820, 58, '#fff')}<text x="64" y="1030" font-family="Helvetica" font-size="26" fill="#fff" opacity="0.85">${esc(o.sub)}</text><text x="820" y="1030" font-family="Helvetica" font-weight="700" font-size="26" fill="${o.accent}">${esc(o.brand)}</text></svg>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1080"><rect width="1080" height="1080" fill="${o.bg}"/>${texture}<rect x="64" y="96" width="64" height="8" fill="${o.accent}"/><text x="64" y="160" font-family="Helvetica" font-weight="700" font-size="30" fill="#fff" opacity="0.9">${esc(o.brand)}</text>${head(wrap(o.headline, 18), 64, 420, 82, '#fff')}<text x="64" y="960" font-family="Helvetica" font-size="30" fill="#fff" opacity="0.85">${esc(o.sub)}</text></svg>`;
}

export async function seedDemo(prisma: PrismaClient) {
  if (await prisma.customer.findUnique({ where: { slug: 'northwind-software-labs' } })) { console.log('demo already present'); return; }
  const admin = await prisma.user.findUniqueOrThrow({ where: { email: 'admin@voilamark.test' } });
  const priya = await prisma.user.findUniqueOrThrow({ where: { email: 'priya@voilamark.test' } });
  const arjun = await prisma.user.findUniqueOrThrow({ where: { email: 'arjun@voilamark.test' } });
  const hash = (p: string) => bcrypt.hash(p, 10);
  const svc = { content: true, publishing: true, forms: true, discovery: true, campaigns: true };
  const limits = { monthlyCredits: 400, monthlyAiBudgetUsd: 25, monthlySearchLimit: 60, monthlyEmailLimit: 800, monthlyPostLimit: 24 };

  let sunrise = await prisma.customer.findFirst({ where: { slug: 'sunrise-multispeciality-clinic' } });
  if (!sunrise) sunrise = await prisma.customer.create({ data: { name: 'Sunrise Multispeciality Clinic', slug: 'sunrise-multispeciality-clinic', industry: 'Healthcare & clinics', brand: { create: {} } } });
  sunrise = await prisma.customer.update({ where: { id: sunrise.id }, data: { status: 'ACTIVE', onboardingStep: 6, website: 'https://sunrise-clinic.test', contactName: 'Dr Kavya Rao', contactEmail: 'kavya@sunrise-clinic.test', contactPhone: '+91 40 5555 0101', services: svc, ...limits } });
  const northwind = await prisma.customer.create({ data: { name: 'Northwind Software Labs', slug: 'northwind-software-labs', industry: 'Software & IT services', website: 'https://northwind-labs.test', contactName: 'Rahul Menon', contactEmail: 'ops@northwind-labs.test', status: 'ACTIVE', onboardingStep: 6, services: svc, ...limits, createdById: admin.id, brand: { create: {} } } });
  const harbour = await prisma.customer.create({ data: { name: 'Harbourline Realty', slug: 'harbourline-realty', industry: 'Real estate', website: 'https://harbourline.test', contactName: 'Sneha Pillai', status: 'ACTIVE', onboardingStep: 6, services: { ...svc, campaigns: false }, ...limits, createdById: admin.id, brand: { create: {} } } });
  const bright = await prisma.customer.create({ data: { name: 'Brightpath Academy', slug: 'brightpath-academy', industry: 'Education', website: 'https://brightpath.test', contactName: 'Anita Joseph', status: 'ONBOARDING', onboardingStep: 3, services: { content: true, publishing: true, forms: true, discovery: false, campaigns: false }, createdById: admin.id, brand: { create: {} } } });

  const logos = {
    s: await store(sunrise.id, 'LOGO', 'sunrise-logo.png', await png(logoSvg('Sunrise Clinic', '#0E7C66', 'cross'))),
    n: await store(northwind.id, 'LOGO', 'northwind-logo.png', await png(logoSvg('Northwind Labs', '#3550E8', 'n'))),
    h: await store(harbour.id, 'LOGO', 'harbourline-logo.png', await png(logoSvg('Harbourline Realty', '#B4532A', 'roof'))),
    b: await store(bright.id, 'LOGO', 'brightpath-logo.png', await png(logoSvg('Brightpath Academy', '#7A3FB0', 'book'))),
  };

  await prisma.brandProfile.update({ where: { customerId: sunrise.id }, data: {
    logoAssetId: logos.s.id, colors: ['#0E7C66', '#12332C', '#F4B860'], writingTone: 'Warm, reassuring and precise', visualStyles: ['Clinical and trustworthy', 'Warm and human'], objectives: ['Generate qualified enquiries', 'Grow corporate health partnerships'],
    summary: 'A 60-bed multispeciality clinic in Hyderabad offering corporate health check-ups, executive health plans and day-care procedures, with same-day reports.',
    services: [{ name: 'Corporate health check-ups', description: 'On-site and in-clinic screening for teams of 20 to 2,000' }, { name: 'Executive health plans', description: 'Annual plans with a named physician' }, { name: 'Day-care procedures', description: 'Same-day procedures with recovery suites' }],
    products: [], targetIndustries: ['IT services', 'Manufacturing', 'Banking'], locations: ['Hyderabad', 'Secunderabad'], jobRoles: ['HR manager', 'Head of people', 'Admin manager'], companySizes: ['51–200', '201–1,000', '1,000+'], requirements: ['Annual employee health check-ups', 'Pre-employment medicals'], exclusions: ['Other hospitals', 'Insurance agents'], reviewedAt: new Date(), reviewedById: priya.id,
  } });
  await prisma.brandProfile.update({ where: { customerId: northwind.id }, data: {
    logoAssetId: logos.n.id, colors: ['#3550E8', '#0F1B3D', '#33C9A0'], writingTone: 'Clear, confident and practical', visualStyles: ['Clean and minimal', 'Technical and precise'], objectives: ['Generate qualified enquiries'],
    summary: 'A 40-person software studio building clinic, logistics and retail platforms with fixed milestones and weekly demos.',
    services: [{ name: 'Clinic management software', description: 'Appointments, records and billing for multi-branch clinics' }, { name: 'Custom web and mobile apps', description: 'Product design and engineering' }, { name: 'AI automation', description: 'Document and workflow automation' }],
    targetIndustries: ['Healthcare', 'Logistics', 'Retail'], locations: ['Hyderabad', 'Bengaluru', 'Pune'], jobRoles: ['Clinic owner', 'Hospital administrator', 'COO'], companySizes: ['11–50', '51–200'], requirements: ['Practice management software', 'Appointment booking app'], exclusions: ['Software agencies'], reviewedAt: new Date(), reviewedById: arjun.id,
  } });
  await prisma.brandProfile.update({ where: { customerId: harbour.id }, data: { logoAssetId: logos.h.id, colors: ['#B4532A', '#2B1A12', '#E9D8C4'], writingTone: 'Calm and premium', visualStyles: ['Premium and refined'], summary: 'Commercial office leasing in HITEC City and Gachibowli.', services: [{ name: 'Office leasing', description: 'Managed and bare-shell offices' }] } });
  await prisma.brandProfile.update({ where: { customerId: bright.id }, data: { logoAssetId: logos.b.id, colors: ['#7A3FB0', '#1E1530'], writingTone: 'Encouraging and clear', summary: 'Coaching institute for engineering and medical entrance exams.' } });

  await prisma.customerAssignment.createMany({ data: [
    { customerId: sunrise.id, userId: priya.id, isLead: true }, { customerId: sunrise.id, userId: arjun.id },
    { customerId: northwind.id, userId: arjun.id, isLead: true }, { customerId: harbour.id, userId: priya.id, isLead: true }, { customerId: bright.id, userId: priya.id, isLead: true },
  ], skipDuplicates: true });
  await prisma.user.createMany({ data: [
    { email: 'kavya@sunrise-clinic.test', name: 'Dr Kavya Rao', role: 'CUSTOMER', customerId: sunrise.id, passwordHash: await hash('Sunrise-Demo-2026'), passwordChangedAt: new Date() },
    { email: 'ops@northwind-labs.test', name: 'Rahul Menon', role: 'CUSTOMER', customerId: northwind.id, passwordHash: await hash('Northwind-Demo-2026'), passwordChangedAt: new Date() },
  ], skipDuplicates: true });
  const kavya = await prisma.user.findUniqueOrThrow({ where: { email: 'kavya@sunrise-clinic.test' } });
  const rahul = await prisma.user.findUniqueOrThrow({ where: { email: 'ops@northwind-labs.test' } });

  // Forms
  const consent = (n: string) => `I agree that ${n} may contact me about this enquiry by email or phone.`;
  const fields = [
    { key: 'fullName', type: 'text', label: 'Full name', required: true }, { key: 'company', type: 'text', label: 'Company name', required: true },
    { key: 'email', type: 'email', label: 'Business email', required: true }, { key: 'phone', type: 'tel', label: 'Phone number', required: false },
    { key: 'requirements', type: 'textarea', label: 'Project requirements', required: true },
  ];
  let sForm = await prisma.enquiryForm.findFirst({ where: { customerId: sunrise.id } });
  if (!sForm) sForm = await prisma.enquiryForm.create({ data: { customerId: sunrise.id, name: 'Corporate check-up consultation', slug: 'sunrisecorp', campaign: 'March check-ups', headline: 'Plan your team’s health check-ups', fields, consentText: consent(sunrise.name), successMessage: 'Thank you. Our corporate desk will call you within one working day.' } });
  const nForm = await prisma.enquiryForm.create({ data: { customerId: northwind.id, name: 'Free product consultation', slug: 'northwindfree', campaign: 'Clinic software launch', headline: 'Tell us about your clinic', fields, consentText: consent(northwind.name), submitLabel: 'Request a free consultation', successMessage: 'Thanks. We reply within one working day.' } });

  // Content (drafts, approvals, scheduled). Nothing is marked as published.
  const { approvalHash } = await import('../src/api/features/content/content.route.js');
  const content = async (c: any, approver: any, o: { title: string; caption: string; hashtags: string[]; status: any; when?: Date; design?: Parameters<typeof designSvg>[0]; formId?: string; slug?: string }) => {
    const media = o.design ? [(await store(c.id, 'RENDER', `${o.title}.png`, await png(designSvg(o.design)))).id] : [];
    const ctaUrl = o.slug ? `http://localhost:5192/f/${o.slug}` : null;
    const base = { caption: o.caption, hashtags: o.hashtags, mediaAssetIds: media, headline: o.design?.headline ?? null, ctaUrl };
    const approved = ['APPROVED', 'SCHEDULED'].includes(o.status);
    const item = await prisma.contentItem.create({ data: { customerId: c.id, type: 'LINKEDIN_POST', title: o.title, objective: o.title, ...base, formId: o.formId ?? null, status: o.status, scheduledAt: o.when ?? null, createdById: priya.id, approvedAt: approved ? new Date() : null, approvedById: approved ? approver.id : null, approvedHash: approved ? approvalHash(base as any) : null } });
    await prisma.contentEvent.create({ data: { customerId: c.id, contentId: item.id, action: 'CREATED', actorId: priya.id } });
    if (o.status !== 'DRAFT') await prisma.contentEvent.create({ data: { customerId: c.id, contentId: item.id, action: 'SUBMITTED', actorId: priya.id } });
    if (approved) await prisma.contentEvent.create({ data: { customerId: c.id, contentId: item.id, action: 'APPROVED', comment: 'Looks good', actorId: approver.id } });
    if (o.status === 'SCHEDULED') await prisma.contentEvent.create({ data: { customerId: c.id, contentId: item.id, action: 'SCHEDULED', actorId: priya.id } });
    return item;
  };
  const S = { bg: '#0E7C66', panel: '#12332C', accent: '#F4B860', brand: 'Sunrise Clinic' };
  const N = { bg: '#3550E8', panel: '#0F1B3D', accent: '#33C9A0', brand: 'Northwind Labs' };
  await content(sunrise, kavya, { title: 'March check-ups: one morning', status: 'SCHEDULED', when: at(2, 10), slug: sForm.slug, formId: sForm.id, hashtags: ['CorporateWellness', 'EmployeeHealth', 'Hyderabad'], caption: `Most HR teams plan annual check-ups in March, then spend weeks on schedules and follow-ups.\n\nWe run them on-site in one morning: registration, tests and a doctor consultation, with reports the same evening.\n\nPlanning this year’s check-ups? Request a consultation: http://localhost:5192/f/${sForm.slug}`, design: { ...S, layout: 'statement', headline: 'Healthier teams start with one morning a year', sub: 'On-site check-ups for teams of 20 to 2,000' } });
  await content(sunrise, kavya, { title: 'What a corporate check-up includes', status: 'SCHEDULED', when: at(6, 11, 30), hashtags: ['PreventiveCare', 'HRLeaders'], caption: 'A good corporate check-up is not a long list of tests. It is the right tests for your team’s age and work, explained in plain language.\n\nHere is what we include by default, and what we add for desk-based and shift-based teams.', design: { ...S, layout: 'split', headline: 'The right tests, explained simply', sub: 'Desk teams · Shift teams · Leadership' } });
  await content(sunrise, kavya, { title: 'Executive health plans', status: 'IN_REVIEW', hashtags: ['ExecutiveHealth'], caption: 'Your leadership team travels, skips meals and sleeps less than it should. An executive health plan gives each leader a named physician and one annual day that covers everything.', design: { ...S, layout: 'band', headline: 'One named physician for every leader', sub: 'Executive health plans' } });
  await content(sunrise, kavya, { title: 'Pre-employment medicals in 48 hours', status: 'APPROVED', hashtags: ['Hiring', 'HR'], caption: 'Hiring fast? Pre-employment medicals at Sunrise take one visit, and reports reach your HR inbox within 48 hours.', design: { ...S, layout: 'statement', headline: 'Pre-employment medicals in 48 hours', sub: 'One visit · Reports to HR' } });
  await content(sunrise, kavya, { title: 'Monsoon health tips', status: 'DRAFT', hashtags: ['Monsoon'], caption: 'Draft: five practical ways to keep teams healthy through the monsoon.' });
  await content(northwind, rahul, { title: 'Clinic software launch', status: 'SCHEDULED', when: at(3, 9, 30), slug: nForm.slug, formId: nForm.id, hashtags: ['HealthTech', 'ClinicManagement'], caption: `Clinics lose an hour a day to phone bookings and paper files.\n\nOur clinic platform brings appointments, records and billing into one place, built with three Hyderabad clinics over the last year.\n\nRun a clinic? Get a free consultation: http://localhost:5192/f/${nForm.slug}`, design: { ...N, layout: 'band', headline: 'Give every clinic an extra hour a day', sub: 'Appointments · Records · Billing' } });
  await content(northwind, rahul, { title: 'Weekly demos, fixed milestones', status: 'IN_REVIEW', hashtags: ['SoftwareDevelopment'], caption: 'Every Northwind project ships something you can click every Friday. Fixed milestones, weekly demos, no surprises at the end.', design: { ...N, layout: 'split', headline: 'Something you can click, every Friday', sub: 'Fixed milestones and weekly demos' } });
  await content(northwind, rahul, { title: 'AI document automation', status: 'SCHEDULED', when: at(9, 10), hashtags: ['Automation'], caption: 'Invoices, prescriptions, delivery notes: we automate the documents your team retypes every day.', design: { ...N, layout: 'statement', headline: 'Stop retyping documents', sub: 'AI automation for operations teams' } });
  await content(harbour, admin, { title: 'Managed offices in HITEC City', status: 'SCHEDULED', when: at(4, 12), hashtags: ['OfficeSpace', 'Hyderabad'], caption: 'Move-in ready offices for teams of 20 to 200, ten minutes from the metro.', design: { bg: '#B4532A', panel: '#2B1A12', accent: '#E9D8C4', brand: 'Harbourline', layout: 'split', headline: 'Move in on Monday', sub: 'Managed offices · HITEC City' } });

  // Leads and enquiries
  const lead = async (c: any, o: any, form?: any) => {
    const created = new Date(Date.now() - (o.ago ?? 1) * DAY);
    const l = await prisma.lead.create({ data: { customerId: c.id, source: o.source ?? 'INBOUND_FORM', stage: o.stage ?? 'NEW_ENQUIRY', name: o.name, company: o.company, email: o.email, phone: o.phone, requirement: o.requirement, aiSummary: o.aiSummary, aiCategory: o.aiCategory, platform: form ? 'LINKEDIN' : null, campaign: form?.campaign ?? null, formId: form?.id ?? null, assignedToId: o.assigned ?? priya.id, dealValue: o.value ?? null, qualifiedAt: o.stage && o.stage !== 'NEW_ENQUIRY' ? new Date(created.getTime() + DAY) : null, closedAt: ['WON', 'LOST'].includes(o.stage) ? new Date(Date.now() - 2 * DAY) : null, lostReason: o.lostReason, lastContactAt: created, nextFollowUpAt: o.next ?? null, createdAt: created } });
    if (form) {
      const e = await prisma.enquiry.create({ data: { customerId: c.id, formId: form.id, leadId: l.id, data: { fullName: o.name, company: o.company, email: o.email, requirements: o.requirement }, platform: 'LINKEDIN', campaign: form.campaign, consent: true, consentText: form.consentText, dedupeHash: crypto.randomUUID(), createdAt: created } });
      await prisma.leadActivity.create({ data: { customerId: c.id, leadId: l.id, kind: 'ENQUIRY', body: `Enquiry via “${form.name}” (${form.campaign}) on linkedin`, meta: { enquiryId: e.id }, createdAt: created } });
      await prisma.auditLog.create({ data: { action: 'enquiry.received', customerId: c.id, entityType: 'lead', entityId: l.id, meta: { name: l.name, company: l.company }, createdAt: created } });
    }
    return l;
  };
  await lead(sunrise, { name: 'Meera Iyer', company: 'Lotus Analytics', email: 'meera@lotus-analytics.test', requirement: 'Annual health check-ups for 140 employees at the HITEC City office in April.', aiSummary: 'Annual check-ups for 140 employees, on-site, in April.', aiCategory: 'New project', ago: 0.2 }, sForm);
  await lead(sunrise, { name: 'Vikram Shetty', company: 'Brightwave Logistics', email: 'vikram@brightwave.test', phone: '+91 98480 11223', requirement: 'Pre-employment medicals for about 60 new drivers each quarter.', aiSummary: 'Recurring pre-employment medicals, about 60 per quarter.', aiCategory: 'New project', ago: 1 }, sForm);
  await lead(sunrise, { name: 'Farah Khan', company: 'Cedar Bank', email: 'farah.khan@cedarbank.test', requirement: 'Executive health plans for 12 senior leaders.', stage: 'QUALIFIED', value: 360000, ago: 6, next: at(1, 15) }, sForm);
  const sm = await lead(sunrise, { name: 'Arjun Reddy', company: 'Kestrel Motors', email: 'arjun.reddy@kestrel.test', requirement: 'On-site check-ups for 900 plant workers across two shifts.', stage: 'MEETING', value: 1350000, ago: 9, next: at(1, 11) }, sForm);
  await prisma.task.create({ data: { customerId: sunrise.id, leadId: sm.id, kind: 'MEETING', title: 'Site visit and proposal walkthrough', dueAt: at(1, 11), durationMin: 60, location: 'Kestrel Motors, Medchal plant', assignedToId: priya.id } });
  await lead(sunrise, { name: 'Neha Varma', company: 'Orbit Design Studio', email: 'neha@orbitdesign.test', requirement: 'Check-ups for 35 employees.', stage: 'PROPOSAL', value: 140000, ago: 14 }, sForm);
  await lead(sunrise, { name: 'Sai Kumar', company: 'Pinnacle Textiles', email: 'sai@pinnacletex.test', requirement: 'Annual check-ups for 220 staff.', stage: 'WON', value: 610000, ago: 20 }, sForm);
  await lead(sunrise, { name: 'Ritu Agarwal', company: 'Aster Schools', email: 'ritu@asterschools.test', requirement: 'Health camp for teachers.', stage: 'LOST', lostReason: 'Chose a provider closer to the campus', value: 90000, ago: 25 }, sForm);
  await lead(northwind, { name: 'Dr Sanjay Gupta', company: 'Gupta Eye Clinics', email: 'sanjay@guptaeye.test', requirement: 'Appointment booking and records for four branches.', aiSummary: 'Multi-branch eye clinic wants booking plus records.', aiCategory: 'New project', ago: 0.5, assigned: arjun.id }, nForm);
  await lead(northwind, { name: 'Pooja Nair', company: 'Swift Couriers', email: 'pooja@swiftcouriers.test', requirement: 'Automate delivery note entry.', stage: 'NEGOTIATION', value: 900000, ago: 12, assigned: arjun.id }, nForm);

  // Prospects (outbound) and a draft campaign. Nothing is sent.
  const search = await prisma.discoverySearch.create({ data: { customerId: northwind.id, mode: 'REQUIREMENT', brief: 'Clinics in Hyderabad that need practice management software', filters: { location: 'Hyderabad', freshnessDays: 90 }, queries: ['"looking for" clinic management software Hyderabad', 'site:linkedin.com/posts "need" clinic software Hyderabad'], provider: 'serper', status: 'SUCCEEDED', resultCount: 14, newProspects: 3, createdById: arjun.id, finishedAt: new Date(Date.now() - 2 * 3600_000) } });
  const ok = (n: string) => ({ ok: true, note: n }); const no = (n: string) => ({ ok: false, note: n }); const na = (n: string) => ({ ok: null, note: n });
  const prospect = async (o: any) => {
    const p = await prisma.prospect.create({ data: { customerId: northwind.id, searchId: search.id, dedupeKey: o.domain ?? o.url, companyName: o.company, website: o.domain ? `https://${o.domain}` : null, domain: o.domain ?? null, industry: 'Healthcare', location: 'Hyderabad', personName: o.person ?? null, personTitle: o.title ?? null, email: o.email ?? null, emailSourceUrl: o.email ? `https://${o.domain}/contact` : null, emailStatus: o.email ? 'VALID' : 'NONE', requirement: o.req, evidence: [{ url: o.url, title: o.sourceTitle, quote: o.quote, date: new Date(Date.now() - o.days * DAY).toISOString() }], sourceUrls: [o.url], fitScore: o.fit, intentScore: o.intent, confidenceScore: o.conf, status: o.status, rejectReason: o.reject ?? null, verification: o.checks } });
    await prisma.discoveryResult.create({ data: { customerId: northwind.id, searchId: search.id, url: o.url, urlHash: crypto.createHash('sha256').update(o.url).digest('hex'), title: o.sourceTitle, snippet: o.quote, domain: o.domain ?? 'linkedin.com', publishedAt: new Date(Date.now() - o.days * DAY), dateSource: o.domain ? 'provider' : 'linkedin-activity-id', position: 1, query: 'demo', prospectId: p.id } });
    return p;
  };
  const p1 = await prospect({ company: 'Lotus Multispeciality Clinic', domain: 'lotusclinic.test', email: 'admin@lotusclinic.test', person: 'Dr Ananya Rao', title: 'Medical Director', req: 'Replace paper records with a practice management system across two branches.', url: 'https://lotusclinic.test/news/it-modernisation', sourceTitle: 'IT modernisation at Lotus Clinic', quote: 'We are looking for a practice management system to replace paper records.', days: 12, fit: 84, intent: 78, conf: 90, status: 'VERIFIED', checks: { source: ok('Source page read (robots.txt allowed)'), identity: ok('Website title “Lotus Multispeciality Clinic | Hyderabad” matches'), contact: ok('admin@lotusclinic.test found on /contact · domain accepts email; matches the company domain'), evidence: ok('Evidence quote found verbatim in the source'), relevance: ok('Clinic, buyer, explicit need') } });
  const p2 = await prospect({ company: 'Neem Hospitals', domain: 'neemhospitals.test', email: 'it@neemhospitals.test', req: 'Online appointment booking for the outpatient department.', url: 'https://neemhospitals.test/news/opd-booking', sourceTitle: 'Neem Hospitals plans online OPD booking', quote: 'seeking a vendor for online OPD appointment booking', days: 20, fit: 76, intent: 66, conf: 82, status: 'VERIFIED', checks: { source: ok('Source page read'), identity: ok('Website title matches'), contact: ok('it@neemhospitals.test found on /contact · domain accepts email'), evidence: ok('Quote found verbatim') } });
  await prospect({ company: 'Ravi Dental Care', url: 'https://www.linkedin.com/posts/ravi-dental_clinic-software-activity-7400000000000000000-demo', req: 'Software to manage three dental branches.', sourceTitle: 'Ravi K on LinkedIn: Looking for clinic software for our 3 branches', quote: 'Looking for clinic management software for our 3 branches.', days: 4, fit: 70, intent: 82, conf: 40, status: 'NEEDS_VERIFICATION', checks: { source: na('linkedin.com is a platform; only the search snippet is used'), identity: na('No company website found in the source'), contact: no('No business email published on the company website'), evidence: ok('Quote found verbatim') } });
  await prospect({ company: 'Acme Softworks', domain: 'acmesoftworks.test', url: 'https://acmesoftworks.test/clinic-software', req: null, sourceTitle: 'Acme Softworks: we offer clinic software', quote: '', days: 30, fit: 10, intent: 5, conf: 50, status: 'REJECTED', reject: 'Seller, agency or job post, not a buyer', checks: { relevance: no('Seller, agency or job post, not a buyer') } });
  const camp = await prisma.campaign.create({ data: { customerId: northwind.id, name: 'Clinic software · Hyderabad', status: 'DRAFT', steps: [{ delayDays: 0, subject: 'Help with {{requirement|your software project}}', body: 'Hi {{firstName|there}},\n\nWe are Northwind Software Labs. We build clinic platforms with fixed milestones and weekly demos.\n\nIf you share a little about the scope, I will reply with an approach and a ballpark estimate.\n\nRahul' }, { delayDays: 3, subject: 'Re: Help with {{requirement|your software project}}', body: 'Hi {{firstName|there}},\n\nA quick follow-up in case my last email got buried.\n\nRahul' }], quietStartHour: 19, quietEndHour: 9, startAt: at(1, 10), createdById: arjun.id } });
  await prisma.campaignRecipient.createMany({ data: [p1, p2].map((p) => ({ customerId: northwind.id, campaignId: camp.id, prospectId: p.id, email: p.email!, name: p.personName })) });

  // Inbox: inbound messages only, waiting for a reply. Nothing is presented as sent.
  const convo = async (c: any, o: { name: string; email: string; subject: string; text: string; cls: string; rec: string; leadName?: string; hours: number }) => {
    const l = o.leadName ? await prisma.lead.findFirst({ where: { customerId: c.id, name: o.leadName } }) : null;
    const t = await prisma.emailThread.create({ data: { customerId: c.id, subject: o.subject, contactEmail: o.email, contactName: o.name, leadId: l?.id ?? null, classification: o.cls, classifiedBy: 'AI', recommendation: o.rec, unread: true, lastMessageAt: new Date(Date.now() - o.hours * 3600_000) } });
    await prisma.emailMessage.create({ data: { customerId: c.id, threadId: t.id, direction: 'IN', fromAddr: o.email, toAddr: c.contactEmail ?? 'desk@example.test', subject: o.subject, bodyText: o.text, status: 'RECEIVED', messageId: `<${crypto.randomUUID()}@demo.test>`, receivedAt: t.lastMessageAt } });
  };
  await convo(sunrise, { name: 'Farah Khan', email: 'farah.khan@cedarbank.test', subject: 'Executive health plan details', leadName: 'Farah Khan', hours: 3, cls: 'MORE_INFO', rec: 'Send the plan inclusions and pricing for 12 leaders, then offer a call.', text: 'Hello Dr Rao,\n\nThank you for the call. Could you share what the executive plan includes and the per-person cost for 12 leaders? Our CFO would like to review it this week.\n\nRegards,\nFarah' });
  await convo(sunrise, { name: 'Arjun Reddy', email: 'arjun.reddy@kestrel.test', subject: 'Site visit on Thursday', leadName: 'Arjun Reddy', hours: 20, cls: 'MEETING', rec: 'Confirm Thursday 11:00 and send a calendar invitation.', text: 'Thursday at 11 works for the plant visit. Please bring the two-shift schedule we discussed.\n\nArjun' });
  await convo(northwind, { name: 'Dr Sanjay Gupta', email: 'sanjay@guptaeye.test', subject: 'Re: your enquiry', leadName: 'Dr Sanjay Gupta', hours: 5, cls: 'INTERESTED', rec: 'Reply today and propose a short call with two time options.', text: 'Yes, we would like to see a demo. Our main problem is the queue at the front desk every morning.\n\nSanjay' });

  for (const [action, cust, meta] of [['customer.enrolled', northwind.id, {}], ['content.approved', sunrise.id, { title: 'Pre-employment medicals in 48 hours' }], ['lead.stage_changed', sunrise.id, { name: 'Sai Kumar', stage: 'WON' }], ['discovery.completed', northwind.id, { newProspects: 3 }], ['content.submitted', northwind.id, { title: 'Weekly demos, fixed milestones' }]] as const) {
    await prisma.auditLog.create({ data: { action, customerId: cust, actorId: action === 'content.approved' ? kavya.id : priya.id, meta } });
  }
  console.log('demo workspace created');
}
