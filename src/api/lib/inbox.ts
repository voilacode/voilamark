/**
 * Inbox processing.
 *  - Privacy: only messages that answer a VoilaMark thread, or come from a known lead or prospect
 *    of this customer, are imported. The rest of the customer's mailbox is never stored.
 *  - Bounces mark the original email as bounced and suppress the address.
 *  - A human reply stops automated follow-ups immediately; auto-replies (out of office) do not.
 *  - Sending a reply records the real SMTP outcome: accepted, failed, or unconfirmed.
 */
import crypto from 'node:crypto';
import { db, decryptSecret, audit } from './core.js';
import { fetchNewMessages, sendMail, stripQuoted, type InboundMessage } from './providers/mail.js';
import { suppress } from './unsubscribe.js';
import { enqueue } from './queue.js';
import { notifyUsers, customerAudience } from './notify.js';
import { generateJson, ProviderUnavailable } from './providers/openai.js';
import { ReplyClassSchema, replyPrompt, REPLY_CLASSES } from './ai.js';
import { BudgetError } from './usage.js';

export type ReplyClass = (typeof REPLY_CLASSES)[number];

export async function syncMailbox(customerId: string) {
  const d = await db();
  const conn = await d.connection.findUnique({ where: { customerId_kind: { customerId, kind: 'IMAP' } } });
  if (!conn?.secretEnc || conn.status !== 'CONNECTED') return { imported: 0, skipped: 0 };
  const settings = { ...(conn.meta as any), ...decryptSecret<any>(conn.secretEnc, `${customerId}:IMAP`) };
  const meta = conn.meta as any;
  let sinceUid = Number(meta.lastUid ?? 0);
  let result;
  try {
    result = await fetchNewMessages(settings, sinceUid);
    if (meta.uidValidity && result.uidValidity !== meta.uidValidity) {
      sinceUid = 0; // mailbox was rebuilt: read again; duplicates are skipped by Message-ID
      result = await fetchNewMessages(settings, 0);
    }
  } catch (e: any) {
    await d.connection.update({ where: { id: conn.id }, data: { status: 'ERROR', lastError: `Inbox sync failed: ${String(e.message).slice(0, 200)}`, lastCheckedAt: new Date() } });
    throw e;
  }
  let imported = 0; let skipped = 0; let maxUid = sinceUid;
  for (const m of result.messages) {
    maxUid = Math.max(maxUid, m.uid);
    (await importMessage(customerId, m)) ? imported++ : skipped++;
  }
  await d.connection.update({ where: { id: conn.id }, data: { meta: { ...meta, lastUid: maxUid, uidValidity: result.uidValidity, lastSyncAt: new Date().toISOString() }, lastCheckedAt: new Date(), lastError: null } });
  return { imported, skipped };
}

export async function importMessage(customerId: string, m: InboundMessage): Promise<boolean> {
  const d = await db();
  if (m.isBounce) return handleBounce(customerId, m);
  if (m.messageId && (await d.emailMessage.findUnique({ where: { customerId_messageId: { customerId, messageId: m.messageId } } }))) return false;

  // Match to an existing thread by headers first, then by known contact.
  const refs = [m.inReplyTo, ...m.references].filter(Boolean) as string[];
  let thread = refs.length ? (await d.emailMessage.findFirst({ where: { customerId, messageId: { in: refs } }, include: { thread: true } }))?.thread ?? null : null;
  if (!thread) thread = await d.emailThread.findFirst({ where: { customerId, contactEmail: m.from }, orderBy: { lastMessageAt: 'desc' } });
  let lead = await d.lead.findFirst({ where: { customerId, email: m.from } });
  const prospect = await d.prospect.findFirst({ where: { customerId, email: m.from } });
  if (!thread && !lead && !prospect) return false; // not ours: never stored
  if (!thread) thread = await d.emailThread.create({ data: { customerId, subject: m.subject, contactEmail: m.from, contactName: m.fromName ?? lead?.name ?? prospect?.personName ?? null, leadId: lead?.id ?? null, prospectId: prospect?.id ?? null } });

  let msg;
  try {
    msg = await d.emailMessage.create({ data: { customerId, threadId: thread.id, direction: 'IN', fromAddr: m.from, toAddr: m.to, subject: m.subject, bodyText: stripQuoted(m.text || '') || '(no text content)', messageId: m.messageId, inReplyTo: m.inReplyTo, status: 'RECEIVED', imapUid: m.uid, receivedAt: m.date } });
  } catch { return false; }
  await d.emailThread.update({ where: { id: thread.id }, data: { unread: true, lastMessageAt: m.date, contactName: thread.contactName ?? m.fromName } });

  if (!m.autoSubmitted) {
    // A person replied: stop every automated follow-up to this address in this workspace.
    await d.campaignRecipient.updateMany({ where: { customerId, email: m.from, status: { in: ['ACTIVE', 'PENDING'] } }, data: { status: 'REPLIED', nextSendAt: null } });
    if (prospect && !['INTERESTED', 'CONVERTED'].includes(prospect.status)) await d.prospect.update({ where: { id: prospect.id }, data: { status: 'REPLIED' } });
    if (lead) {
      await d.lead.update({ where: { id: lead.id }, data: { lastContactAt: m.date } });
      await d.leadActivity.create({ data: { customerId, leadId: lead.id, kind: 'EMAIL_IN', body: `${m.fromName ?? m.from}: ${m.subject}`, meta: { messageId: msg.id, threadId: thread.id } } });
    }
  }
  await enqueue({ type: 'inbox.classify', customerId, payload: { messageId: msg.id }, dedupeKey: `classify:${msg.id}`, maxAttempts: 2 });
  await audit(null, 'inbox.reply_received', { customerId, entityType: 'thread', entityId: thread.id, meta: { from: m.fromName ?? m.from } });
  return true;
}

async function handleBounce(customerId: string, m: InboundMessage) {
  const d = await db();
  const email = m.bouncedRecipient;
  const original = m.inReplyTo ? await d.emailMessage.findFirst({ where: { customerId, messageId: m.inReplyTo } }) : email ? await d.emailMessage.findFirst({ where: { customerId, toAddr: email, direction: 'OUT' }, orderBy: { createdAt: 'desc' } }) : null;
  const target = email ?? original?.toAddr;
  if (!target) return false;
  if (original) await d.emailMessage.update({ where: { id: original.id }, data: { status: 'BOUNCED', error: `Bounce: ${m.subject}`.slice(0, 300) } });
  await suppress(customerId, target, 'BOUNCE');
  return true;
}

/** Keyword rules used when AI is not available (and as a safety net for unsubscribe requests). */
export function ruleClassify(text: string): ReplyClass {
  const t = text.toLowerCase();
  if (/unsubscribe|remove me|stop (emailing|sending)|do not contact|take me off/.test(t)) return 'UNSUBSCRIBE';
  if (/out of (the )?office|on leave|auto(matic)?[- ]reply|away until/.test(t)) return 'UNCLEAR';
  if (/not interested|no thanks|no, thank|not looking|not a priority|we('| a)re all set/.test(t)) return 'NOT_INTERESTED';
  if (/\b(call|meeting|meet|schedule|calendar|available on|zoom|teams invite)\b/.test(t)) return 'MEETING';
  if (/pricing|price|cost|quote|brochure|details|more information|send (me )?more|case stud/.test(t)) return 'MORE_INFO';
  if (/next (month|quarter|year)|later|after (the )?\w+ (holidays|launch)|circle back/.test(t)) return 'FOLLOW_UP_LATER';
  if (/interested|sounds good|keen|yes,? (please|let'?s)|tell me more|let'?s talk/.test(t)) return 'INTERESTED';
  return 'UNCLEAR';
}

const RECOMMEND: Record<ReplyClass, string> = {
  INTERESTED: 'Reply today and propose a short call with two time options.',
  MORE_INFO: 'Send the requested details and offer a call to walk through them.',
  MEETING: 'Confirm a time and send a calendar invitation.',
  FOLLOW_UP_LATER: 'Set a follow-up task for the date they mentioned.',
  NOT_INTERESTED: 'Thank them and close the conversation. Follow-ups are already stopped.',
  UNSUBSCRIBE: 'They have been unsubscribed. No further emails will be sent.',
  UNCLEAR: 'Read the message; it may be an automatic reply.',
};

export async function classifyMessage(messageId: string) {
  const d = await db();
  const msg = await d.emailMessage.findUnique({ where: { id: messageId }, include: { thread: true } });
  if (!msg || msg.direction !== 'IN' || msg.thread.classifiedBy === 'PERSON') return;
  const original = await d.emailMessage.findFirst({ where: { threadId: msg.threadId, direction: 'OUT' }, orderBy: { createdAt: 'desc' } });
  let cls: ReplyClass = ruleClassify(msg.bodyText);
  let by = 'RULE'; let recommendation = RECOMMEND[cls];
  if (cls !== 'UNSUBSCRIBE') {
    try {
      const p = replyPrompt(original?.bodyText ?? '', msg.bodyText);
      const { data } = await generateJson({ customerId: msg.customerId, purpose: 'CLASSIFY_REPLY', system: p.system, user: p.user, schema: ReplyClassSchema, idempotencyKey: `classify:${msg.id}`, credits: 0, refId: msg.id, maxOutputTokens: 400 });
      cls = data.classification; by = 'AI'; recommendation = data.recommendation || RECOMMEND[cls];
    } catch (e) { if (!(e instanceof BudgetError || e instanceof ProviderUnavailable)) throw e; }
  }
  await applyClassification(msg.threadId, cls, by, recommendation);
}

/** Side effects of a classification (shared by AI, rules and a person's correction). */
export async function applyClassification(threadId: string, cls: ReplyClass, by: string, recommendation?: string, actorId?: string | null) {
  const d = await db();
  const thread = await d.emailThread.update({ where: { id: threadId }, data: { classification: cls, classifiedBy: by, recommendation: recommendation ?? RECOMMEND[cls] } });
  const customerId = thread.customerId;
  if (cls === 'UNSUBSCRIBE') await suppress(customerId, thread.contactEmail, 'REPLY_UNSUBSCRIBE');
  if (cls === 'NOT_INTERESTED' || cls === 'UNSUBSCRIBE') await d.campaignRecipient.updateMany({ where: { customerId, email: thread.contactEmail, status: { in: ['ACTIVE', 'PENDING', 'REPLIED'] } }, data: { status: cls === 'UNSUBSCRIBE' ? 'UNSUBSCRIBED' : 'STOPPED', nextSendAt: null } });
  if (['INTERESTED', 'MEETING', 'MORE_INFO'].includes(cls) && !thread.leadId) {
    // Outbound prospect who responded positively → interested lead in the customer's CRM.
    const prospect = thread.prospectId ? await d.prospect.findUnique({ where: { id: thread.prospectId } }) : null;
    const existing = prospect ? await d.lead.findUnique({ where: { prospectId: prospect.id } }) : await d.lead.findFirst({ where: { customerId, email: thread.contactEmail } });
    const lead = existing ?? await d.lead.create({
      data: {
        customerId, source: 'OUTBOUND_EMAIL', stage: 'NEW_ENQUIRY', name: prospect?.personName ?? thread.contactName ?? thread.contactEmail, company: prospect?.companyName ?? null,
        email: thread.contactEmail, phone: prospect?.phone ?? null, title: prospect?.personTitle ?? null, requirement: prospect?.requirement ?? null, prospectId: prospect?.id ?? null,
        campaign: thread.campaignId ? (await d.campaign.findUnique({ where: { id: thread.campaignId } }))?.name : null, aiCategory: cls === 'MEETING' ? 'Meeting requested' : cls === 'MORE_INFO' ? 'More information requested' : 'Interested', lastContactAt: new Date(),
        assignedToId: (await customerAudience(customerId)).leadEmployee,
      },
    });
    await d.emailThread.update({ where: { id: thread.id }, data: { leadId: lead.id } });
    if (prospect) await d.prospect.update({ where: { id: prospect.id }, data: { status: 'INTERESTED' } });
    if (!existing) {
      await d.leadActivity.create({ data: { customerId, leadId: lead.id, kind: 'SYSTEM', body: `Replied to outreach: ${cls === 'MEETING' ? 'asked for a meeting' : cls === 'MORE_INFO' ? 'asked for more information' : 'interested'}`, meta: { threadId: thread.id } } });
      const { employees, customerUsers } = await customerAudience(customerId);
      await notifyUsers([...employees, ...customerUsers], { customerId, kind: 'INTERESTED_LEAD', title: `Interested reply from ${lead.name}${lead.company ? ` (${lead.company})` : ''}`, body: thread.subject, link: `/inbox?customer=${customerId}&thread=${thread.id}`, email: true });
    }
  }
  if (actorId) await audit(null, 'inbox.classified_by_person', { customerId, entityType: 'thread', entityId: thread.id, meta: { classification: cls, actorId } });
}

/** Send a reply (or a first email to a lead) from the customer's mailbox. Reports the real outcome. */
export async function sendFromMailbox(o: { customerId: string; threadId?: string | null; leadId?: string | null; to: string; subject: string; body: string; sentById: string; requestId: string }) {
  const d = await db();
  const key = `manual:${o.requestId}`;
  const dupe = await d.emailMessage.findUnique({ where: { idempotencyKey: key } });
  if (dupe) return dupe;
  const conn = await d.connection.findUnique({ where: { customerId_kind: { customerId: o.customerId, kind: 'SMTP' } } });
  if (!conn?.secretEnc || conn.status !== 'CONNECTED') throw Object.assign(new Error('The customer\'s sending mailbox is not connected. Ask the Voilacode team to connect it.'), { statusCode: 409 });
  const smtp = { ...(conn.meta as any), ...decryptSecret<any>(conn.secretEnc, `${o.customerId}:SMTP`) };
  const fromEmail = smtp.fromEmail || smtp.user;
  let threadId = o.threadId ?? null;
  if (!threadId) {
    const lead = o.leadId ? await d.lead.findUnique({ where: { id: o.leadId } }) : null;
    threadId = (await d.emailThread.create({ data: { customerId: o.customerId, subject: o.subject, contactEmail: o.to.toLowerCase(), contactName: lead?.name ?? null, leadId: o.leadId ?? null } })).id;
  }
  const prev = await d.emailMessage.findMany({ where: { threadId, messageId: { not: null } }, orderBy: { createdAt: 'asc' }, select: { messageId: true } });
  const messageId = `<${crypto.randomUUID()}@${fromEmail.split('@')[1]}>`;
  const msg = await d.emailMessage.create({ data: { customerId: o.customerId, threadId, direction: 'OUT', fromAddr: fromEmail, toAddr: o.to, subject: o.subject, bodyText: o.body, messageId, inReplyTo: prev.at(-1)?.messageId ?? null, status: 'SENDING', idempotencyKey: key, sentById: o.sentById } });
  try {
    const out = await sendMail(smtp, { from: fromEmail, to: o.to, subject: o.subject, text: o.body, messageId, inReplyTo: prev.at(-1)?.messageId, references: prev.map((p) => p.messageId!) });
    const ok = out.accepted.length > 0;
    const upd = await d.emailMessage.update({ where: { id: msg.id }, data: ok ? { status: 'SENT', sentAt: new Date(), providerResponse: out.response.slice(0, 300) } : { status: 'FAILED', error: out.response.slice(0, 300) } });
    await d.emailThread.update({ where: { id: threadId }, data: { lastMessageAt: new Date(), unread: false } });
    if (ok && o.leadId) {
      await d.lead.update({ where: { id: o.leadId }, data: { lastContactAt: new Date() } });
      await d.leadActivity.create({ data: { customerId: o.customerId, leadId: o.leadId, kind: 'EMAIL_OUT', body: o.subject, meta: { messageId: msg.id, threadId }, actorId: o.sentById } });
    }
    return upd;
  } catch (e: any) {
    const lost = !['EAUTH', 'ECONNREFUSED', 'ENOTFOUND'].includes(String(e?.code)) && !(Number(e?.responseCode) >= 400);
    return d.emailMessage.update({ where: { id: msg.id }, data: lost ? { status: 'UNCERTAIN', error: `No confirmation from the mail server: ${String(e.message).slice(0, 200)}` } : { status: 'FAILED', error: String(e.message).slice(0, 300) } });
  }
}
