/**
 * AI summary and category for a new enquiry. If AI is not approved or the budget is used up, the
 * enquiry is unaffected (it is already in the customer's Leads); the summary is simply skipped.
 */
import type { Job } from '@prisma/client';
import { db } from '../lib/core.js';
import { generateJson, ProviderUnavailable } from '../lib/providers/openai.js';
import { EnquirySummarySchema, enquiryPrompt, brandContext } from '../lib/ai.js';
import { BudgetError } from '../lib/usage.js';

export async function summarizeEnquiry(job: Job) {
  const { leadId, enquiryId } = job.payload as { leadId: string; enquiryId: string };
  const d = await db();
  const [lead, enquiry] = await Promise.all([d.lead.findUnique({ where: { id: leadId } }), d.enquiry.findUnique({ where: { id: enquiryId } })]);
  if (!lead || !enquiry || lead.aiSummary) return;
  const [c, b] = await Promise.all([d.customer.findUniqueOrThrow({ where: { id: lead.customerId } }), d.brandProfile.findUnique({ where: { customerId: lead.customerId } })]);
  const p = enquiryPrompt(brandContext(c, b), enquiry.data as Record<string, unknown>);
  try {
    const { data } = await generateJson({ customerId: c.id, purpose: 'ENQUIRY_SUMMARY', system: p.system, user: p.user, schema: EnquirySummarySchema, idempotencyKey: `enquiry:${enquiry.id}`, credits: 0, refType: 'ENQUIRY', refId: enquiry.id, maxOutputTokens: 800 });
    await d.lead.update({ where: { id: lead.id }, data: { aiSummary: data.summary, aiCategory: data.category } });
    await d.leadActivity.create({ data: { customerId: c.id, leadId: lead.id, kind: 'SYSTEM', body: `AI summary: ${data.summary}`, meta: { category: data.category, urgency: data.urgency, suggestedReply: data.suggestedReply } } });
  } catch (e) {
    if (e instanceof BudgetError || e instanceof ProviderUnavailable) return; // no AI available: leave the enquiry as submitted
    throw e;
  }
}
