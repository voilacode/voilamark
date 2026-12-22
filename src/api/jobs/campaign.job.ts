/**
 * Campaign sending from the customer's own mailbox.
 *
 * Guarantees:
 *  - Only the frozen, approved subject and body are sent (approval hash re-checked before each send).
 *  - One EmailMessage per recipient step (unique idempotency key). A crash after the SMTP
 *    transaction started leaves SENDING → UNCERTAIN on redelivery; it is never sent twice.
 *  - Suppression list, stop-on-reply, quiet hours, weekends, daily and monthly limits are checked
 *    before every send.
 *  - "Sent" is recorded only when the SMTP server accepted the recipient; rejections are recorded
 *    as bounced and the address is suppressed.
 */
import crypto from 'node:crypto';
import type { Job } from '@prisma/client';
import { Prisma } from '@prisma/client';
import { db, decryptSecret, audit } from '../lib/core.js';
import { sendMail } from '../lib/providers/mail.js';
import { unsubscribeLinks, isSuppressed, suppress } from '../lib/unsubscribe.js';
import { reserve, settle, release, BudgetError } from '../lib/usage.js';
import { approvalHashOf, prepareFixed } from '../features/campaigns/campaigns.route.js';
import { generateJson, ProviderUnavailable } from '../lib/providers/openai.js';
import { PersonalizeSchema, personalizePrompt, brandContext } from '../lib/ai.js';
import { notifyUsers, customerAudience } from '../lib/notify.js';
import { enqueue } from '../lib/queue.js';

export function localClock(tz: string, d = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: 'numeric', weekday: 'short', hour12: false }).formatToParts(d).map((p) => [p.type, p.value]));
  return { hour: Number(parts.hour) % 24, weekend: ['Sat', 'Sun'].includes(parts.weekday) };
}

export function inSendingWindow(c: { timezone: string; quietStartHour: number; quietEndHour: number; sendWeekends: boolean }, d = new Date()) {
  const { hour, weekend } = localClock(c.timezone, d);
  if (weekend && !c.sendWeekends) return false;
  if (c.quietStartHour === c.quietEndHour) return true; // no quiet hours
  return c.quietEndHour <= c.quietStartHour ? hour >= c.quietEndHour && hour < c.quietStartHour : hour >= c.quietEndHour || hour < c.quietStartHour;
}

/** Scheduler step: queue due emails for running campaigns, respecting the window and the daily limit. */
export async function queueDueEmails() {
  const d = await db();
  const running = await d.campaign.findMany({ where: { status: 'RUNNING', startAt: { lte: new Date() } } });
  for (const c of running) {
    if (!inSendingWindow(c)) continue;
    const sent24h = await d.emailMessage.count({ where: { campaignId: c.id, direction: 'OUT', createdAt: { gte: new Date(Date.now() - 86400_000) } } });
    const room = c.dailyLimit - sent24h;
    if (room <= 0) continue;
    const due = await d.campaignRecipient.findMany({ where: { campaignId: c.id, status: 'ACTIVE', nextSendAt: { lte: new Date() } }, orderBy: { nextSendAt: 'asc' }, take: Math.min(room, 25) });
    for (const r of due) await enqueue({ type: 'campaign.send', customerId: c.customerId, payload: { recipientId: r.id, step: r.nextStep, campaignId: c.id }, dedupeKey: `send:${r.id}:${r.nextStep}`, maxAttempts: 3 });
    const left = await d.campaignRecipient.count({ where: { campaignId: c.id, status: { in: ['PENDING', 'ACTIVE'] } } });
    if (!left) await d.campaign.updateMany({ where: { id: c.id, status: 'RUNNING' }, data: { status: 'COMPLETED' } });
  }
}

function classifySmtpError(e: any): 'retry' | 'auth' | 'uncertain' | 'reject' {
  const code = String(e?.code || '');
  const rc = Number(e?.responseCode || 0);
  if (code === 'EAUTH' || rc === 535 || rc === 534) return 'auth';
  if (rc >= 500 && rc < 600) return 'reject';
  if (['ECONNREFUSED', 'ENOTFOUND', 'EDNS', 'ECONNECTION', 'ESOCKET'].includes(code) && !e?.command) return 'retry';
  if (rc >= 400 && rc < 500) return 'retry';
  return 'uncertain'; // timeouts or connection loss mid-transaction: the server may have accepted it
}

export async function sendCampaignEmail(job: Job) {
  const { recipientId, step } = job.payload as { recipientId: string; step: number };
  const d = await db();
  const r = await d.campaignRecipient.findUnique({ where: { id: recipientId } });
  if (!r || r.status !== 'ACTIVE' || r.nextStep !== step) return;
  const c = await d.campaign.findUniqueOrThrow({ where: { id: r.campaignId } });
  if (c.status !== 'RUNNING') return;

  // Approved content only.
  const all = await d.campaignRecipient.findMany({ where: { campaignId: c.id }, select: { id: true, drafts: true } });
  if (approvalHashOf(c.steps, all.map((x) => [x.id, x.drafts])) !== c.approvedHash) {
    await d.campaign.update({ where: { id: c.id }, data: { status: 'PAUSED' } });
    await audit(null, 'campaign.paused_integrity', { customerId: c.customerId, entityType: 'campaign', entityId: c.id });
    return;
  }
  const draft = (r.drafts as Array<{ subject: string; body: string }>)[step];
  if (!draft) { await d.campaignRecipient.update({ where: { id: r.id }, data: { status: 'COMPLETED', nextSendAt: null } }); return; }

  // Stop conditions.
  if (await isSuppressed(c.customerId, r.email)) { await d.campaignRecipient.update({ where: { id: r.id }, data: { status: 'UNSUBSCRIBED', nextSendAt: null } }); return; }
  if (r.threadId && (await d.emailMessage.count({ where: { threadId: r.threadId, direction: 'IN' } }))) { await d.campaignRecipient.update({ where: { id: r.id }, data: { status: 'REPLIED', nextSendAt: null } }); return; }
  if (!inSendingWindow(c)) return; // the scheduler will queue it again in the next window

  const key = `${r.id}:${step}`;
  const existing = await d.emailMessage.findUnique({ where: { idempotencyKey: key } });
  if (existing) {
    if (existing.status === 'SENDING') await d.emailMessage.update({ where: { id: existing.id }, data: { status: 'UNCERTAIN', error: 'The worker stopped during sending; not retried to avoid a duplicate email.' } });
    if (['SENT', 'SENDING', 'UNCERTAIN'].includes(existing.status)) await advance(r, c, step, existing.threadId);
    return;
  }

  const smtpConn = await d.connection.findUnique({ where: { customerId_kind: { customerId: c.customerId, kind: 'SMTP' } } });
  if (!smtpConn?.secretEnc || smtpConn.status !== 'CONNECTED') {
    await d.campaign.update({ where: { id: c.id }, data: { status: 'PAUSED' } });
    const { employees } = await customerAudience(c.customerId);
    await notifyUsers(employees, { customerId: c.customerId, kind: 'CAMPAIGN_PAUSED', title: `Campaign paused: ${c.name}`, body: 'The sending mailbox is not connected.', link: `/campaigns/${c.id}`, email: true });
    return;
  }
  const smtp = { ...(smtpConn.meta as any), ...decryptSecret<any>(smtpConn.secretEnc, `${c.customerId}:SMTP`) };
  const fromEmail = (smtp.fromEmail || smtp.user) as string;

  // Monthly email allowance (one unit per email; retries reuse the same key).
  let ledger;
  try { ledger = await reserve({ customerId: c.customerId, kind: 'EMAIL', provider: 'smtp', estMicroUsd: 0, credits: 0, units: 1, idempotencyKey: `email:${key}`, refType: 'CAMPAIGN', refId: c.id }); }
  catch (e) {
    if (e instanceof BudgetError) { await d.campaign.update({ where: { id: c.id }, data: { status: 'PAUSED' } }); await audit(null, 'campaign.paused_limit', { customerId: c.customerId, entityType: 'campaign', entityId: c.id, meta: { reason: e.message } }); return; }
    throw e;
  }

  // Thread: follow-ups reply in the same conversation.
  let threadId = r.threadId;
  if (!threadId) {
    const t = await d.emailThread.create({ data: { customerId: c.customerId, subject: draft.subject, contactEmail: r.email, contactName: r.name, prospectId: r.prospectId, campaignId: c.id, recipientId: r.id } });
    threadId = t.id;
    await d.campaignRecipient.update({ where: { id: r.id }, data: { threadId } });
  }
  const previous = await d.emailMessage.findMany({ where: { threadId, messageId: { not: null } }, orderBy: { createdAt: 'asc' }, select: { messageId: true } });
  const domain = fromEmail.split('@')[1] || 'voilamark.local';
  const messageId = `<${crypto.randomUUID()}@${domain}>`;
  const links = unsubscribeLinks(c.customerId, r.email);
  const customer = await d.customer.findUniqueOrThrow({ where: { id: c.customerId } });
  const text = `${draft.body}\n\n—\n${customer.name}${customer.website ? ` · ${customer.website}` : ''}\nIf you would rather not receive emails from ${customer.name}, unsubscribe here: ${links.page}`;

  let msg;
  try {
    msg = await d.emailMessage.create({ data: { customerId: c.customerId, threadId, direction: 'OUT', campaignId: c.id, recipientId: r.id, step, fromAddr: fromEmail, toAddr: r.email, subject: draft.subject, bodyText: text, messageId, inReplyTo: previous.at(-1)?.messageId ?? null, status: 'SENDING', idempotencyKey: key } });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return; // another worker owns this send
    throw e;
  }

  try {
    const out = await sendMail(smtp, {
      from: fromEmail, to: r.email, subject: draft.subject, text, messageId, inReplyTo: previous.at(-1)?.messageId,
      references: previous.map((p) => p.messageId!).filter(Boolean),
      headers: { 'List-Unsubscribe': `<${links.oneClick}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click', 'X-VoilaMark-Campaign': c.id },
    });
    if (out.accepted.includes(r.email) || out.accepted.length) {
      await d.emailMessage.update({ where: { id: msg.id }, data: { status: 'SENT', sentAt: new Date(), providerResponse: out.response.slice(0, 300) } });
      await settle(ledger.id);
      await d.emailThread.update({ where: { id: threadId }, data: { lastMessageAt: new Date() } });
      await advance(r, c, step, threadId);
    } else {
      await d.emailMessage.update({ where: { id: msg.id }, data: { status: 'BOUNCED', error: out.response.slice(0, 300) } });
      await release(ledger.id);
      await suppress(c.customerId, r.email, 'BOUNCE');
    }
  } catch (e: any) {
    const kind = classifySmtpError(e);
    if (kind === 'uncertain') {
      await d.emailMessage.update({ where: { id: msg.id }, data: { status: 'UNCERTAIN', error: `No confirmation from the mail server: ${String(e.message).slice(0, 200)}` } });
      await settle(ledger.id);
      await advance(r, c, step, threadId); // do not resend: the email may have been delivered
      return;
    }
    await d.emailMessage.delete({ where: { id: msg.id } }).catch(() => {});
    await release(ledger.id);
    if (kind === 'reject') {
      await d.emailMessage.create({ data: { customerId: c.customerId, threadId, direction: 'OUT', campaignId: c.id, recipientId: r.id, step, fromAddr: fromEmail, toAddr: r.email, subject: draft.subject, bodyText: text, status: 'BOUNCED', error: String(e.message).slice(0, 300), idempotencyKey: key } });
      await suppress(c.customerId, r.email, 'BOUNCE');
      return;
    }
    if (kind === 'auth') {
      await d.connection.update({ where: { id: smtpConn.id }, data: { status: 'ERROR', lastError: String(e.message).slice(0, 300) } });
      await d.campaign.update({ where: { id: c.id }, data: { status: 'PAUSED' } });
      const { employees } = await customerAudience(c.customerId);
      await notifyUsers(employees, { customerId: c.customerId, kind: 'CAMPAIGN_PAUSED', title: `Campaign paused: ${c.name}`, body: 'The mailbox rejected the login. Update the SMTP password and resume.', link: `/campaigns/${c.id}`, email: true });
      return;
    }
    throw e; // temporary problem before sending: retried by the queue
  }
}

async function advance(r: { id: string; prospectId: string }, c: { id: string; steps: any }, step: number, threadId: string | null) {
  const d = await db();
  const steps = c.steps as Array<{ delayDays: number }>;
  const next = step + 1;
  if (next >= steps.length) await d.campaignRecipient.update({ where: { id: r.id }, data: { status: 'COMPLETED', nextStep: next, nextSendAt: null, threadId } });
  else await d.campaignRecipient.updateMany({ where: { id: r.id, status: 'ACTIVE', nextStep: step }, data: { nextStep: next, nextSendAt: new Date(Date.now() + steps[next].delayDays * 86400_000), threadId } });
}

/** AI-prepared opening lines, generated before approval from verified data only. */
export async function personalizeRecipient(job: Job) {
  const { recipientId } = job.payload as { recipientId: string };
  const d = await db();
  const r = await d.campaignRecipient.findUnique({ where: { id: recipientId } });
  if (!r) return;
  const c = await d.campaign.findUniqueOrThrow({ where: { id: r.campaignId } });
  if (c.status !== 'DRAFT') return;
  const p = await d.prospect.findUniqueOrThrow({ where: { id: r.prospectId } });
  const [cust, b] = await Promise.all([d.customer.findUniqueOrThrow({ where: { id: c.customerId } }), d.brandProfile.findUnique({ where: { customerId: c.customerId } })]);
  let opening = '';
  try {
    const pr = personalizePrompt(brandContext(cust, b), { companyName: p.companyName, personName: p.personName, requirement: p.requirement, evidence: (p.evidence as any[])?.[0]?.quote || null });
    opening = (await generateJson({ customerId: c.customerId, purpose: 'PERSONALIZE', system: pr.system, user: pr.user, schema: PersonalizeSchema, idempotencyKey: `personalize:${r.id}:${c.updatedAt.getTime()}`, credits: 0, refId: r.id, maxOutputTokens: 300 })).data.opening;
  } catch (e) {
    if (!(e instanceof BudgetError || e instanceof ProviderUnavailable)) throw e;
  }
  await d.campaignRecipient.update({ where: { id: r.id }, data: { variables: { ...(r.variables as any), opening } } });
  await prepareFixed(c.id, { [r.id]: opening });
}
