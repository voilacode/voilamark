/**
 * Deterministic stand-ins for OpenAI used by automated tests (and by a developer who explicitly sets
 * VM_PROVIDER_MODE=mock outside production). Outputs are derived only from the input text and are
 * marked "Test mode" so they can never be mistaken for real AI output.
 */
import sharp from 'sharp';

const pick = (text: string, label: string) => text.match(new RegExp(`${label}: (.+)`))?.[1]?.trim() ?? '';

export function mockJson(purpose: string, user: string): unknown {
  switch (purpose) {
    case 'PROFILE':
      return {
        summary: `Test mode summary for ${pick(user, 'Business name') || 'the business'}.`, industry: 'Software & IT services',
        products: [], services: [{ name: 'Custom software', description: 'Test mode service' }], differentiators: [], writingTone: 'Clear and practical',
        targetIndustries: ['Healthcare'], locations: ['Hyderabad'], jobRoles: ['Operations head'], requirements: ['Practice management software'], objectives: ['Generate qualified enquiries'],
        confidence: 'low', gaps: ['Test mode: no real analysis was run'],
      };
    case 'CONCEPTS': {
      const n = Number(user.match(/Write (\d) concept/)?.[1] ?? 3);
      const biz = pick(user, 'Business').split(' (')[0] || 'Your business';
      const link = pick(user, 'Enquiry link to include in the caption');
      return {
        concepts: Array.from({ length: n }, (_, i) => ({
          angle: ['Problem first', 'Customer outcome', 'Behind the work'][i] ?? `Angle ${i + 1}`,
          headline: [`What slows ${biz}'s customers down`, 'A clearer way to get it done', 'How the work actually happens'][i] ?? 'Headline',
          caption: `Test mode caption ${i + 1} for ${biz}.${link ? `\n\nRequest a free consultation: ${link}` : ''}`,
          hashtags: ['testmode', 'voilamark'],
          cta: pick(user, 'Call to action') || 'Request a free consultation',
          visual: { subject: 'A professional at work in a bright office', composition: 'Subject on the right third', setting: 'Modern office', lighting: 'Soft daylight', palette: 'Indigo and warm neutrals', textSpace: 'on the left' },
          slides: user.includes('carousel') ? [{ title: 'Slide one', body: 'Test mode slide' }, { title: 'Slide two', body: 'Test mode slide' }] : [],
        })),
      };
    }
    case 'VIDEO_SCRIPT':
      return { title: 'Test mode video', script: 'Test mode script.', scenes: [{ text: 'Scene one', visual: 'Office', durationSec: 3 }, { text: 'Scene two', visual: 'Team', durationSec: 3 }, { text: 'Scene three', visual: 'Handshake', durationSec: 3 }] };
    case 'ENQUIRY_SUMMARY': {
      const req = pick(user, 'requirements') || pick(user, 'requirement') || pick(user, 'message');
      return { summary: `Test mode: ${req.slice(0, 160) || 'enquiry received'}`, category: 'New project', urgency: 'normal', suggestedReply: 'Thank you for reaching out. Could we schedule a short call this week to understand your requirement?' };
    }
    case 'CLASSIFY_REPLY': {
      const r = (user.split('Their reply:')[1] || '').toLowerCase();
      const c = /unsubscribe|remove me|stop email/.test(r) ? 'UNSUBSCRIBE'
        : /not interested|no thanks|no, thank/.test(r) ? 'NOT_INTERESTED'
        : /call|meeting|meet|schedule|calendar/.test(r) ? 'MEETING'
        : /pricing|price|details|brochure|more information|send more/.test(r) ? 'MORE_INFO'
        : /later|next quarter|next month/.test(r) ? 'FOLLOW_UP_LATER'
        : /interested|sounds good|keen|yes/.test(r) ? 'INTERESTED' : 'UNCLEAR';
      return { classification: c, confidence: 0.9, reason: 'Test mode keyword rule', recommendation: c === 'MEETING' ? 'Propose two time slots.' : 'Reply personally.' };
    }
    case 'VERIFY_PROSPECT': {
      const title = pick(user, 'Title');
      const url = pick(user, 'URL');
      const snippet = pick(user, 'Snippet');
      const company = title.split(/ [-|–] /)[0].slice(0, 120);
      const vendor = /we offer|our services|hiring|job|vacancy|agency/i.test(`${title} ${snippet}`);
      const need = /looking for|need|seeking|require|rfp|request for proposal/i.test(`${title} ${snippet}`);
      return {
        isRelevant: !vendor, companyName: company, website: url ? new URL(url).origin : '', industry: '', location: '', personName: '', personTitle: '',
        requirement: need ? snippet.slice(0, 200) : '', isBuyer: !vendor, isVendorOrJobPost: vendor,
        fitScore: vendor ? 10 : 72, intentScore: need && !vendor ? 75 : 10, evidenceQuote: need ? snippet.slice(0, 200) : '', reasons: ['Test mode heuristic'],
        companySummary: `${company} (test mode summary)`, companyServices: ['Test service'], companySize: user.match(/\d+ (?:employees|branches)/i)?.[0] ?? '',
      };
    }
    case 'DISCOVERY_QUERIES': {
      const brief = pick(user, 'Brief');
      return { queries: [`${brief} -site:indeed.com`, `"looking for" ${brief}`].slice(0, Number(user.match(/at most (\d+)/)?.[1] ?? 2)) };
    }
    case 'PERSONALIZE':
      return { opening: `I came across ${pick(user, 'Recipient company') || 'your team'} and the note about ${pick(user, 'Verified requirement') || 'your plans'}.` };
    default:
      return {};
  }
}

export async function mockImage(size: string, prompt: string): Promise<Buffer> {
  const [w, h] = size.split('x').map(Number);
  const hue = [...prompt].reduce((a, c) => a + c.charCodeAt(0), 0) % 360;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue},45%,62%)"/><stop offset="1" stop-color="hsl(${(hue + 40) % 360},40%,30%)"/></linearGradient></defs>
    <rect width="100%" height="100%" fill="url(#g)"/>
    <text x="50%" y="50%" fill="rgba(255,255,255,.75)" font-family="Helvetica" font-size="${Math.round(w / 22)}" text-anchor="middle">Test mode image</text></svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}
