/**
 * VoilaMark AI tasks: prompts and output schemas in one place.
 * Rules shared by every prompt: use only the facts provided, never invent companies, people,
 * contact details, statistics or claims, and say "unknown" rather than guess.
 */
import { z } from 'zod';
import type { BrandProfile, Customer } from '@prisma/client';

export const GROUNDING = `Use only the facts given in this message. Never invent companies, people, email addresses, phone numbers, prices, statistics, awards, testimonials or claims. If something is not stated, leave it empty or say "unknown".`;

const str = (max: number) => z.string().max(max);
const list = (max: number, len = 160) => z.array(z.string().max(len)).max(max).default([]);

/* ---------- Brand intelligence ---------- */
export const ProfileSchema = z.object({
  summary: str(1200),
  industry: str(80),
  products: z.array(z.object({ name: str(120), description: str(400) })).max(20).default([]),
  services: z.array(z.object({ name: str(120), description: str(400) })).max(20).default([]),
  differentiators: list(8, 200),
  writingTone: str(200),
  targetIndustries: list(12),
  locations: list(12),
  jobRoles: list(12),
  requirements: list(12, 200),
  objectives: list(6, 200),
  confidence: z.enum(['high', 'medium', 'low']),
  gaps: list(6, 200),
});

export function profilePrompt(name: string, pages: Array<{ url: string; title: string; description: string; text: string }>) {
  return {
    system: `You are a senior B2B marketing strategist preparing a business profile for a marketing agency. ${GROUNDING} Write in plain, specific language. Products are things sold; services are work performed. "requirements" are the business needs this company's buyers have (what a buyer would search for). "gaps" lists what the website did not make clear so an employee can ask the customer.`,
    user: `Business name: ${name}\n\nWebsite pages (the customer authorized this analysis):\n${pages.map((p) => `--- ${p.url}\nTitle: ${p.title}\nDescription: ${p.description}\n${p.text.slice(0, 6000)}`).join('\n\n')}\n\nReturn JSON with keys: summary, industry, products[{name,description}], services[{name,description}], differentiators[], writingTone, targetIndustries[], locations[], jobRoles[], requirements[], objectives[], confidence (high|medium|low), gaps[].`,
  };
}

export function brandContext(c: Customer, b: BrandProfile | null) {
  const items = (x: any) => (Array.isArray(x) ? x.map((i: any) => (typeof i === 'string' ? i : `${i.name}${i.description ? ` — ${i.description}` : ''}`)).join('; ') : '');
  return [
    `Business: ${c.name} (${c.industry})${c.website ? `, ${c.website}` : ''}`,
    b?.summary && `About: ${b.summary}`,
    items(b?.products) && `Products: ${items(b?.products)}`,
    items(b?.services) && `Services: ${items(b?.services)}`,
    items(b?.differentiators) && `Differentiators: ${items(b?.differentiators)}`,
    b?.writingTone && `Writing tone: ${b.writingTone}`,
    b?.visualStyles?.length && `Visual style: ${b.visualStyles.join(', ')}`,
    b?.objectives?.length && `Marketing objectives: ${b.objectives.join('; ')}`,
    b?.targetIndustries?.length && `Target industries: ${b.targetIndustries.join(', ')}`,
    b?.locations?.length && `Locations: ${b.locations.join(', ')}`,
    b?.jobRoles?.length && `Buyer roles: ${b.jobRoles.join(', ')}`,
    b?.requirements?.length && `Buyer needs: ${b.requirements.join('; ')}`,
    b?.exclusions?.length && `Exclude: ${b.exclusions.join(', ')}`,
  ].filter(Boolean).join('\n');
}

/* ---------- Content concepts ---------- */
export const ConceptsSchema = z.object({
  concepts: z.array(z.object({
    angle: str(120),
    headline: str(140),
    caption: str(2800),
    hashtags: list(8, 40),
    cta: str(140),
    visual: z.object({
      subject: str(300),
      composition: str(300),
      setting: str(300),
      lighting: str(200),
      palette: str(200),
      textSpace: str(120),
    }),
    slides: z.array(z.object({ title: str(100), body: str(300) })).max(10).default([]),
  })).min(1).max(3),
});

export const CONTENT_TYPE_GUIDE: Record<string, string> = {
  LINKEDIN_POST: 'A LinkedIn post: a strong first line, short paragraphs, one clear idea, 120–220 words.',
  CAROUSEL: 'A LinkedIn document carousel: 5–7 slides with a short title and one or two sentences each, plus a caption that introduces it.',
  PRODUCT_PROMOTION: 'A product promotion: lead with the buyer problem, then the product, a concrete benefit and the call to action.',
  ANNOUNCEMENT: 'A business announcement: what is new, why it matters to customers, what to do next. Factual and confident.',
  EDUCATIONAL: 'Educational content: teach one practical thing the audience can use today, without a hard sell.',
  ADVERTISEMENT: 'An advertisement: concise, benefit-led copy with a single offer and call to action.',
  VIDEO: 'A short marketing video caption.',
  CUSTOM: 'A custom design with supporting caption.',
};

export function conceptsPrompt(ctx: string, type: string, objective: string, extra: { cta?: string | null; formUrl?: string | null; count: number }) {
  return {
    system: `You are a senior copywriter and art director at a respected B2B marketing agency. ${GROUNDING} Write for real buyers, not for other marketers: specific, human, no clichés ("in today's fast-paced world", "unlock", "game-changer", "revolutionize", "elevate"), no emoji walls, at most two emoji. Each concept must take a genuinely different angle. Visual direction describes a professional photograph or design (subject, composition, setting, lighting, palette) and where negative space is left for a headline. Never put text, logos or brand names inside the image description.`,
    user: `${ctx}\n\nFormat: ${CONTENT_TYPE_GUIDE[type] ?? CONTENT_TYPE_GUIDE.LINKEDIN_POST}\nObjective: ${objective}\n${extra.cta ? `Call to action: ${extra.cta}\n` : ''}${extra.formUrl ? `Enquiry link to include in the caption: ${extra.formUrl}\n` : ''}\nWrite ${extra.count} concept${extra.count > 1 ? 's' : ''}. JSON: { "concepts": [ { angle, headline, caption, hashtags[], cta, visual: { subject, composition, setting, lighting, palette, textSpace }, slides[{title, body}] } ] }. Hashtags without the # sign.`,
  };
}

/** Structured art direction → image prompt. Text and logos are added later as editable layers. */
export function imagePrompt(v: { subject: string; composition: string; setting: string; lighting: string; palette: string; textSpace: string }, styles: string[], aspect: string) {
  return [
    `Professional commercial photograph for a premium brand campaign. ${v.subject}.`,
    `Setting: ${v.setting}. Composition: ${v.composition}; leave clean negative space ${v.textSpace || 'on one side'} for a headline that will be added later.`,
    `Lighting: ${v.lighting}. Colour palette: ${v.palette}.`,
    styles.length ? `Visual style: ${styles.join(', ')}.` : '',
    `Aspect ratio ${aspect}. Photorealistic, natural skin and materials, shallow depth of field where appropriate, editorial quality, no stock-photo clichés.`,
    'Do not render any text, letters, numbers, logos, watermarks, signage or user-interface elements in the image.',
  ].filter(Boolean).join(' ');
}

/* ---------- Video ---------- */
export const VideoScriptSchema = z.object({
  title: str(120),
  script: str(2000),
  scenes: z.array(z.object({ text: str(140), visual: str(300), durationSec: z.number().min(2).max(10) })).min(3).max(8),
});

export function videoPrompt(ctx: string, objective: string, seconds: number) {
  return {
    system: `You write short marketing videos for LinkedIn that are built from still images with subtle motion, subtitles and a logo end card. ${GROUNDING} Each scene's on-screen text is at most 12 words.`,
    user: `${ctx}\n\nObjective: ${objective}\nTotal length about ${seconds} seconds. JSON: { title, script, scenes: [ { text, visual, durationSec } ] }. "visual" describes a photograph for that scene (no text or logos in it).`,
  };
}

/* ---------- Enquiries and replies ---------- */
export const EnquirySummarySchema = z.object({
  summary: str(400),
  category: str(60),
  urgency: z.enum(['high', 'normal', 'low']),
  suggestedReply: str(1200),
});

export function enquiryPrompt(ctx: string, data: Record<string, unknown>) {
  return {
    system: `You help a business respond to a new website enquiry. ${GROUNDING} Summarize the requirement in one or two sentences, choose a short category (e.g. "New project", "Pricing question", "Partnership", "Support", "Job application", "Spam or irrelevant"), and draft a warm, specific first reply that proposes a next step. Do not promise prices or dates.`,
    user: `${ctx}\n\nEnquiry fields:\n${Object.entries(data).map(([k, v]) => `${k}: ${String(v).slice(0, 2000)}`).join('\n')}\n\nJSON: { summary, category, urgency (high|normal|low), suggestedReply }`,
  };
}

export const REPLY_CLASSES = ['INTERESTED', 'MORE_INFO', 'MEETING', 'FOLLOW_UP_LATER', 'NOT_INTERESTED', 'UNSUBSCRIBE', 'UNCLEAR'] as const;
export const ReplyClassSchema = z.object({
  classification: z.enum(REPLY_CLASSES),
  confidence: z.number().min(0).max(1),
  reason: str(300),
  recommendation: str(300),
});

export function replyPrompt(original: string, reply: string) {
  return {
    system: `Classify a reply to a business outreach email. Labels: INTERESTED (wants to proceed or explore), MORE_INFO (asks for details, pricing or material), MEETING (proposes or accepts a call or meeting), FOLLOW_UP_LATER (not now, try later), NOT_INTERESTED (declines), UNSUBSCRIBE (asks to stop emails or be removed), UNCLEAR (auto-replies, out-of-office, ambiguous). Recommend the next action for the salesperson in one sentence.`,
    user: `Our email:\n${original.slice(0, 2500)}\n\nTheir reply:\n${reply.slice(0, 4000)}\n\nJSON: { classification, confidence (0-1), reason, recommendation }`,
  };
}

/* ---------- Prospects ---------- */
export const ProspectAssessmentSchema = z.object({
  isRelevant: z.boolean(),
  companyName: str(160),
  website: str(300),
  industry: str(80),
  location: str(120),
  personName: str(120),
  personTitle: str(120),
  requirement: str(400),
  isBuyer: z.boolean(),
  isVendorOrJobPost: z.boolean(),
  fitScore: z.number().int().min(0).max(100),
  intentScore: z.number().int().min(0).max(100),
  evidenceQuote: str(400),
  reasons: list(5, 240),
  companySummary: str(300).default(''),
  companyServices: list(6, 80),
  companySize: str(120).default(''),
});

export function prospectPrompt(ctx: string, mode: string, brief: string, item: { title: string; snippet: string; url: string; date?: string | null; pageText?: string }) {
  return {
    system: `You qualify discovery results for a B2B agency. ${GROUNDING} A search result is not a lead. Decide whether it is a real organisation that fits the customer's target audience, and (for requirement searches) whether it shows a genuine, current need for the customer's services. Sellers, agencies, job postings, freelancers offering services, news articles and directories are NOT buyers. Scores: fitScore = how well the organisation matches the target profile; intentScore = strength of evidence that they need these services now (0 when there is no evidence). evidenceQuote must be copied verbatim from the text given, or empty. Leave personName and personTitle empty unless they are written in the text. companySummary = one plain sentence on what the organisation itself does; companyServices = up to 6 services or products it offers, in short words; both only from the text given. companySize = the words in the text that state its size (employees, branches, fleet, locations), copied verbatim. Use an empty string for anything the text does not say; never write "unknown".`,
    user: `${ctx}\n\nSearch mode: ${mode}\nWhat the employee is looking for: ${brief}\n\nResult:\nURL: ${item.url}\nTitle: ${item.title}\nSnippet: ${item.snippet}\n${item.date ? `Date: ${item.date}\n` : ''}${item.pageText ? `Page text:\n${item.pageText.slice(0, 5000)}\n` : ''}\nJSON: { isRelevant, companyName, website, industry, location, personName, personTitle, requirement, isBuyer, isVendorOrJobPost, fitScore, intentScore, evidenceQuote, reasons[], companySummary, companyServices[], companySize }`,
  };
}

export const QueryPlanSchema = z.object({ queries: z.array(str(240)).min(1).max(6) });

export function queryPlanPrompt(ctx: string, mode: string, brief: string, f: { industry?: string; location?: string; businessType?: string; requirement?: string; exclusions?: string[] }, max: number) {
  return {
    system: `You write web search queries (Google syntax) to discover businesses for a B2B agency. GENERAL mode finds organisations that match the audience (their own websites, "about us" pages, business listings). REQUIREMENT mode finds organisations publicly expressing a need (e.g. "looking for", "seeking a vendor", "request for proposal", "need help with"), including public LinkedIn posts via site:linkedin.com/posts. Exclude job boards and directories with -site: operators. Never search for personal data or email addresses.`,
    user: `${ctx}\n\nMode: ${mode}\nBrief: ${brief}\nIndustry: ${f.industry || 'any'}\nLocation: ${f.location || 'any'}\nBusiness type: ${f.businessType || 'any'}\nRequirement: ${f.requirement || 'from brief'}\nExclude: ${(f.exclusions || []).join(', ') || 'none'}\n\nWrite at most ${max} distinct queries, each at most 200 characters including operators. JSON: { queries: [] }`,
  };
}

/* ---------- Email personalisation ---------- */
export const PersonalizeSchema = z.object({ opening: str(400) });

export function personalizePrompt(ctx: string, prospect: { companyName?: string | null; personName?: string | null; requirement?: string | null; evidence?: string | null }) {
  return {
    system: `Write one or two opening sentences for a cold email that show the sender read something real about the recipient. ${GROUNDING} Refer only to the verified facts given. Plain, respectful, no flattery, no questions about their day.`,
    user: `${ctx}\n\nRecipient company: ${prospect.companyName || 'unknown'}\nRecipient name: ${prospect.personName || 'unknown'}\nVerified requirement: ${prospect.requirement || 'unknown'}\nEvidence: ${prospect.evidence || 'none'}\n\nJSON: { opening }`,
  };
}
