/**
 * Answers the questions a customer asks about a lead: do they really need us, where is the proof,
 * what do they do, how do we reach them, and what should we do next.
 * Everything here is derived from stored evidence; nothing is guessed.
 */
import { CircleCheck, CircleHelp, CircleMinus, CircleX, Mail, Phone } from 'lucide-react';
import type { ReactNode } from 'react';
import { cx } from '../../../shared/ui/core';
import { PersonLine, peopleOf } from './People';
import { fmtDate } from '../../../shared/lib/format';

export type NeedLevel = 'yes' | 'maybe' | 'none' | 'no';

const OLD_PROOF_DAYS = 180;
const stated = (s?: string | null) => (s && !/^(unknown|none|n\/?a)$/i.test(s.trim()) ? s.trim() : '');

export const profileOf = (p: any) => ({ summary: '', services: [] as string[], size: '', phoneSourceUrl: null as string | null, ...(p.verification?.profile ?? {}) });

/** The strongest proof we hold: a line copied from the source, newest first. */
export function proofOf(p: any): { url: string; title: string; quote: string; date: string | null } | null {
  const quoted = ((p.evidence ?? []) as any[]).filter((e) => e.quote);
  return quoted.sort((a, b) => String(b.date ?? '').localeCompare(String(a.date ?? '')))[0] ?? null;
}

/** False when the AI check could not run, for example because the monthly credits were used up. */
export const isChecked = (p: any) => p.intentScore != null || p.fitScore != null || p.verification?.relevance?.ok != null;

export function needOf(p: any): { level: NeedLevel; label: string; why: string } {
  if (p.status === 'REJECTED') return { level: 'no', label: 'No', why: p.rejectReason || 'Rejected' };
  if (!isChecked(p)) return { level: 'none', label: 'Not checked', why: String(p.verification?.relevance?.note || 'The AI check has not run for this company.') };
  const proof = proofOf(p);
  const intent = p.intentScore ?? 0;
  if (!proof || intent < 20) return { level: 'none', label: 'No proof yet', why: 'The source does not say they need this service.' };
  if (intent < 40) return { level: 'maybe', label: 'Maybe', why: 'They mention it, but the need is not clear.' };
  if (proof.date && Date.now() - new Date(proof.date).getTime() > OLD_PROOF_DAYS * 86400_000) return { level: 'maybe', label: 'Maybe', why: 'They asked for it, but more than six months ago.' };
  return { level: 'yes', label: 'Yes', why: proof.date ? 'They asked for it in their own words.' : 'They asked for it, but the source has no date.' };
}

export function nextStepOf(p: any): string {
  const need = needOf(p).level;
  if (p.status === 'SUPPRESSED') return 'Do not contact';
  if (p.status === 'CONVERTED') return 'Follow up in CRM';
  if (['REPLIED', 'INTERESTED'].includes(p.status)) return 'Reply in Inbox';
  if (p.status === 'IN_CAMPAIGN') return 'Wait for a reply';
  if (need === 'no') return 'Skip';
  if (!isChecked(p)) return 'Verify again';
  const email = p.email && p.emailStatus === 'VALID';
  if (need === 'yes') return p.phone ? 'Call them' : email ? 'Send an email' : 'Find a contact';
  if (need === 'maybe') return p.phone || email ? 'Ask if they still need it' : 'Find a contact';
  return 'Check the source';
}

const LOOK: Record<NeedLevel, { icon: typeof CircleCheck; tone: string }> = {
  yes: { icon: CircleCheck, tone: 'text-success' }, maybe: { icon: CircleHelp, tone: 'text-warning' },
  none: { icon: CircleMinus, tone: 'text-muted-foreground' }, no: { icon: CircleX, tone: 'text-error' },
};

export function NeedCell({ p }: { p: any }) {
  const n = needOf(p);
  const { icon: Icon, tone } = LOOK[n.level];
  return <span title={n.why} className={cx('inline-flex items-center gap-1.5 whitespace-nowrap text-[13px] font-semibold', tone)}><Icon className="size-4 shrink-0" />{n.label}</span>;
}

/** The best way to reach them; the drawer lists everything. */
export function ContactCell({ p }: { p: any }) {
  if (!p.phone && !p.email && !peopleOf(p).items.some((i) => i.name)) return <span className="text-[12.5px] text-muted-foreground">Not found</span>;
  const row = 'flex items-center gap-1.5';
  return (
    <span className="flex max-w-[210px] flex-col gap-0.5 text-[12.5px]">
      <PersonLine p={p} />
      {p.phone && <span className={row}><Phone className="size-3.5 shrink-0 text-muted-foreground" /><span className="truncate tabular">{p.phone}</span></span>}
      {p.email && <span className={row} title={p.emailStatus === 'VALID' ? 'Email checked' : 'Check this email before using it'}><Mail className={cx('size-3.5 shrink-0', p.emailStatus === 'VALID' ? 'text-success' : 'text-warning')} /><span className="truncate">{p.email}</span></span>}
    </span>
  );
}

/** One line that sums up the leads on screen. */
export function LeadTotals({ rows }: { rows: any[] }) {
  if (!rows.length) return null;
  const n = (f: (p: any) => boolean) => rows.filter(f).length;
  return <p className="text-[13px] text-muted-foreground"><b className="text-foreground">{rows.length}</b> {rows.length === 1 ? 'company' : 'companies'} · <b className="text-success">{n((p) => needOf(p).level === 'yes')}</b> need this now · <b className="text-warning">{n((p) => needOf(p).level === 'maybe')}</b> maybe · <b className="text-foreground">{n((p) => !!p.phone)}</b> with phone · <b className="text-foreground">{n((p) => p.emailStatus === 'VALID')}</b> with checked email</p>;
}

/** Top of the lead drawer: the whole answer in one place. */
export function LeadSummary({ p }: { p: any }) {
  const f = profileOf(p); const need = needOf(p); const proof = proofOf(p);
  const requirement = stated(p.requirement);
  const items: Array<[string, ReactNode]> = [
    ['Do they need this?', <span key="n"><NeedCell p={p} /><span className="block text-[12.5px] text-muted-foreground">{need.why}</span></span>],
    ['Next step', <b key="s">{nextStepOf(p)}</b>],
    ...(requirement ? [['What they want', requirement] as [string, ReactNode]] : []),
    ['Proof', proof ? <span key="p">“{proof.quote}” <a href={proof.url} target="_blank" rel="noreferrer noopener" className="font-semibold text-primary hover:underline">{proof.date ? fmtDate(proof.date) : 'Open source'}</a></span> : 'Not found'],
    ['What they do', f.summary || p.industry || 'Not found'],
    ['Their services', f.services.length ? f.services.join(', ') : 'Not found'],
    ['Company size', f.size || 'Not stated on their pages'],
    ['Location', p.location || 'Not found'],
    ['Person', p.personName ? `${p.personName}${p.personTitle ? `, ${p.personTitle}` : ''}` : 'Not found'],
    ['Phone', p.phone ? <span key="t">{p.phone}{f.phoneSourceUrl && <> · <a href={f.phoneSourceUrl} target="_blank" rel="noreferrer noopener" className="font-semibold text-primary hover:underline">Where we found it</a></>}</span> : 'Not found'],
    ['Email', p.email ? <span key="e">{p.email} · {p.emailStatus === 'VALID' ? 'checked' : 'check before using'}{p.emailSourceUrl && <> · <a href={p.emailSourceUrl} target="_blank" rel="noreferrer noopener" className="font-semibold text-primary hover:underline">Where we found it</a></>}</span> : 'Not found'],
  ];
  return <dl className="flex flex-col gap-2.5">{items.map(([k, v]) => <div key={k} className="grid gap-x-3 text-[13.5px] sm:grid-cols-[130px_1fr]"><dt className="text-muted-foreground">{k}</dt><dd className="min-w-0 break-words">{v}</dd></div>)}</dl>;
}
