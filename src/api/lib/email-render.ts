/**
 * Email templates: variables, rendering and the starter library.
 * Syntax: {{variable}} or {{variable|fallback}}. Only verified prospect data is ever substituted.
 */
export const VARIABLES = ['firstName', 'name', 'company', 'requirement', 'service', 'customerName', 'senderName', 'opening'] as const;

export function render(tpl: string, vars: Record<string, string | null | undefined>) {
  return tpl.replace(/\{\{\s*([a-zA-Z]+)\s*(?:\|([^}]*))?\}\}/g, (_, key: string, fallback?: string) => {
    const v = vars[key];
    return v && String(v).trim() ? String(v).trim() : (fallback ?? '').trim();
  }).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function unknownVariables(tpl: string) {
  return [...tpl.matchAll(/\{\{\s*([a-zA-Z]+)/g)].map((m) => m[1]).filter((k) => !(VARIABLES as readonly string[]).includes(k));
}

export const firstName = (name?: string | null) => (name ? name.trim().split(/\s+/)[0] : null);

export const LIBRARY: Array<{ name: string; industry: string | null; purpose: string; subject: string; body: string; followUps: Array<{ delayDays: number; subject: string; body: string }> }> = [
  {
    name: 'Requirement follow-up', industry: null, purpose: 'Reply to a public requirement',
    subject: 'Re: {{requirement|your requirement}}',
    body: `Hi {{firstName|there}},

{{opening}}

At {{customerName}} we help teams with {{service|this kind of work}}. If it is useful, I can share how we would approach it for {{company|your team}} and what it typically costs.

Would a 20-minute call next week work?

{{senderName}}
{{customerName}}`,
    followUps: [{ delayDays: 4, subject: 'Re: {{requirement|your requirement}}', body: `Hi {{firstName|there}},\n\nJust checking whether this is still open on your side. Happy to send a short proposal if that is easier than a call.\n\n{{senderName}}` }],
  },
  {
    name: 'Healthcare: clinic introduction', industry: 'Healthcare & clinics', purpose: 'Introduce a service to clinics',
    subject: '{{service|A simpler way}} for {{company|your clinic}}',
    body: `Hello {{firstName|Doctor}},

{{opening}}

{{customerName}} works with clinics like {{company|yours}} on {{service|day-to-day operations}}. Most teams we work with save several hours a week at the front desk.

Could I show you how it would look for your clinic? It takes 15 minutes.

Regards,
{{senderName}}
{{customerName}}`,
    followUps: [{ delayDays: 5, subject: 'Following up', body: `Hello {{firstName|Doctor}},\n\nFollowing up on my note last week. If now is not the right time, a one-line reply is enough and I will not write again.\n\n{{senderName}}` }],
  },
  {
    name: 'Software: project enquiry', industry: 'Software & IT services', purpose: 'Offer software delivery',
    subject: 'Help with {{requirement|your software project}}',
    body: `Hi {{firstName|there}},

{{opening}}

We are {{customerName}}. We design and build {{service|custom software}} with a small senior team, fixed milestones and weekly demos.

If you share a little about the scope, I will reply with an approach and a ballpark estimate within two working days.

{{senderName}}`,
    followUps: [
      { delayDays: 3, subject: 'Re: Help with {{requirement|your software project}}', body: `Hi {{firstName|there}},\n\nA quick follow-up in case my last email got buried. Is the project still active?\n\n{{senderName}}` },
      { delayDays: 7, subject: 'Closing the loop', body: `Hi {{firstName|there}},\n\nI will close this thread for now. If the project comes back on the table, reply here and we will pick it up.\n\n{{senderName}}` },
    ],
  },
  {
    name: 'Real estate: buyer outreach', industry: 'Real estate', purpose: 'Introduce listings to businesses',
    subject: 'Office space for {{company|your team}}',
    body: `Hi {{firstName|there}},

{{opening}}

{{customerName}} has {{service|office spaces}} available that may suit {{company|your team}}. I can send floor plans and pricing, or arrange a short site visit.

Which would you prefer?

{{senderName}}
{{customerName}}`,
    followUps: [{ delayDays: 5, subject: 'Floor plans', body: `Hi {{firstName|there}},\n\nShould I send the floor plans across? No obligation.\n\n{{senderName}}` }],
  },
  {
    name: 'Education: institution partnership', industry: 'Education', purpose: 'Partnership with institutions',
    subject: 'A partnership idea for {{company|your institution}}',
    body: `Dear {{firstName|Sir/Madam}},

{{opening}}

{{customerName}} works with institutions on {{service|student programmes}}. I would value 20 minutes to understand your plans for the coming term and see whether we can help.

Warm regards,
{{senderName}}
{{customerName}}`,
    followUps: [{ delayDays: 6, subject: 'Following up', body: `Dear {{firstName|Sir/Madam}},\n\nFollowing up on my earlier note. Please let me know a convenient time, or if someone else handles this.\n\n{{senderName}}` }],
  },
];
