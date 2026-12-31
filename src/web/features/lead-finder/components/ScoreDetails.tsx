/**
 * Explains a prospect's scores and status from its stored verification checks.
 * Confidence is a sum of fixed points; keep CONFIDENCE_POINTS in step with confidence() in src/api/lib/verify.ts.
 * Fit and intent are judged as a whole by the AI, so they show its reasons rather than an invented breakdown.
 */
import type { ReactNode } from 'react';
import { CheckCircle2, CircleDashed, XCircle } from 'lucide-react';
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@voilajsx/uikit/hover-card';
import { cx } from '../../../shared/ui/core';

export type ScoreKind = 'fit' | 'intent' | 'confidence';

export const SCORES: Record<ScoreKind, { label: string; field: string; about: string }> = {
  fit: { label: 'Profile fit', field: 'fitScore', about: 'How well the organisation matches the target audience.' },
  intent: { label: 'Buying intent', field: 'intentScore', about: 'How strong the evidence is that they need these services now.' },
  confidence: { label: 'Confidence', field: 'confidenceScore', about: 'How well the facts were verified. It does not say whether they are a good lead.' },
};

const CONFIDENCE_POINTS = { identity: 35, website: 15, email: 25, riskyEmail: 10, evidence: 15, dated: 10 };

export const relevanceReasons = (p: any): string[] => String(p.verification?.relevance?.note ?? '').split(' · ').map((x) => x.trim()).filter(Boolean);

function confidenceRows(p: any) {
  const identity = p.verification?.identity;
  const evidence: any[] = p.evidence ?? [];
  const pts = CONFIDENCE_POINTS;
  return [
    { label: 'Company name matches its website', max: pts.identity, got: identity?.ok === true ? pts.identity : 0 },
    { label: 'Company website opens', max: pts.website, got: String(identity?.note ?? '').startsWith('Website title') ? pts.website : 0 },
    { label: p.emailStatus === 'RISKY' ? 'Business email found, but risky' : 'Valid business email', max: pts.email, got: p.emailStatus === 'VALID' ? pts.email : p.emailStatus === 'RISKY' ? pts.riskyEmail : 0 },
    { label: 'Quote found in the source', max: pts.evidence, got: evidence.some((e) => e.quote) ? pts.evidence : 0 },
    { label: 'Source has a date', max: pts.dated, got: evidence.some((e) => e.date) ? pts.dated : 0 },
  ];
}

export function ScoreDetails({ p, kind }: { p: any; kind: ScoreKind }) {
  const s = SCORES[kind];
  const value: number | null = p[s.field] ?? null;
  const rows = kind === 'confidence' ? confidenceRows(p) : [];
  const reasons = kind === 'confidence' ? [] : relevanceReasons(p);
  const noQuote = kind === 'intent' && !(p.evidence ?? []).some((e: any) => e.quote);
  return (
    <div className="text-left text-[12.5px] font-normal">
      <p className="flex items-baseline justify-between gap-3"><span className="text-[13.5px] font-semibold">{s.label}</span><span className="text-[15px] font-bold tabular">{value ?? '—'}{value != null && <span className="text-[12px] font-medium text-muted-foreground">/100</span>}</span></p>
      <p className="mt-0.5 text-muted-foreground">{s.about}</p>
      {kind === 'confidence' && value != null && (
        <>
          <ul className="mt-2.5 flex flex-col gap-1.5 border-t border-border pt-2.5">
            {rows.map((r) => (
              <li key={r.label} className="flex items-center gap-2">
                {r.got ? <CheckCircle2 className={cx('size-3.5 shrink-0', r.got === r.max ? 'text-success' : 'text-warning')} /> : <XCircle className="size-3.5 shrink-0 text-muted-foreground" />}
                <span className={cx('flex-1', !r.got && 'text-muted-foreground')}>{r.label}</span>
                <span className="font-semibold tabular">{r.got}<span className="font-medium text-muted-foreground">/{r.max}</span></span>
              </li>
            ))}
          </ul>
          {rows.reduce((a, r) => a + r.got, 0) !== value && <p className="mt-2 text-muted-foreground">The details changed after this score was saved, so the points do not add up to it.</p>}
        </>
      )}
      {kind !== 'confidence' && (
        <div className="mt-2.5 border-t border-border pt-2.5">
          {value == null ? <p className="text-muted-foreground">Not scored: AI verification was not available.</p> : (
            <>
              <p className="font-semibold">What the AI found</p>
              {reasons.length ? <ul className="mt-1 flex list-disc flex-col gap-1 pl-4 text-muted-foreground">{reasons.map((r) => <li key={r}>{r}</li>)}</ul> : <p className="mt-1 text-muted-foreground">No reasons were recorded.</p>}
              {noQuote && <p className="mt-2 text-muted-foreground">No matching quote in the source, so intent is limited to 20.</p>}
            </>
          )}
          <p className="mt-2 text-muted-foreground">{kind === 'fit' ? 'Automatic verification needs 50 or more.' : 'Requirement searches need 40 or more to verify automatically.'}</p>
        </div>
      )}
    </div>
  );
}

/** Shows details on hover or keyboard focus. Portalled, so table scrolling does not clip it. */
function Hover({ children, content }: { children: ReactNode; content: ReactNode }) {
  return (
    <HoverCard openDelay={150} closeDelay={100}>
      <HoverCardTrigger asChild>{children}</HoverCardTrigger>
      <HoverCardContent align="start" collisionPadding={12} className="z-[60] w-80 rounded-lg border border-border bg-card p-3.5 text-foreground shadow-lg" onClick={(e: any) => e.stopPropagation()}>{content}</HoverCardContent>
    </HoverCard>
  );
}

const VERIFIED_LIKE = ['VERIFIED', 'IN_CAMPAIGN', 'REPLIED', 'INTERESTED', 'CONVERTED'];
export const isVerified = (p: any) => VERIFIED_LIKE.includes(p.status);

/** Status as an icon and label. A rejected status is a link that opens the reasons in the drawer. */
export function StatusCell({ p, label, onOpen }: { p: any; label: string; onOpen: (id: string) => void }) {
  const base = 'inline-flex items-center gap-1.5 whitespace-nowrap text-[12.5px] font-semibold';
  if (p.status === 'REJECTED') return (
    <Hover content={<div className="text-[12.5px]"><p className="font-semibold">{p.rejectReason || 'Rejected'}</p><p className="mt-1 text-muted-foreground">Click to see the full details.</p></div>}>
      <button type="button" onClick={(e) => { e.stopPropagation(); onOpen(p.id); }} onKeyDown={(e) => e.stopPropagation()} className={cx(base, 'text-error underline-offset-2 hover:underline')}><XCircle className="size-4" />{label}</button>
    </Hover>
  );
  if (isVerified(p)) return <span className={cx(base, 'text-success')}><CheckCircle2 className="size-4" />{label}</span>;
  return <span className={cx(base, p.status === 'SUPPRESSED' ? 'text-muted-foreground' : 'text-warning')}><CircleDashed className="size-4" />{label}</span>;
}
