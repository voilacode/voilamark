/**
 * Reports: marketing, inbound leads, outbound leads, sales and AI usage, from live records only.
 * Laid out like a statement (figures on hairline rows) so it prints cleanly for customer reviews.
 */
import { useState, type ReactNode } from 'react';
import { Printer } from 'lucide-react';
import { useApi } from '../lib/useApi';
import { qs } from '../lib/api';
import { Button, Segmented, ErrorNote, cx } from '../ui/core';
import { Skeleton } from '../ui/skeleton';
import { fmtMoney, fmtNumber, fmtUsd, fmtDate } from '../lib/format';

const KIND: Record<string, string> = { AI_TEXT: 'AI writing', AI_IMAGE: 'AI images', AI_AUDIO: 'AI voice', SEARCH: 'Discovery searches', EMAIL: 'Campaign emails', VIDEO_RENDER: 'Video rendering' };

export function ReportsView({ customerId, portal }: { customerId: string | null; portal?: boolean }) {
  const [days, setDays] = useState('30');
  const { data, error, loading } = useApi<any>(`/reports${qs({ customerId, days })}`);
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Segmented value={days} onChange={setDays} items={[{ value: '30', label: 'Last 30 days' }, { value: '90', label: '90 days' }, { value: '365', label: '12 months' }]} />
        <Button variant="ghost" icon={<Printer className="size-4" />} onClick={() => window.print()}>Print or save as PDF</Button>
      </div>
      {error && <ErrorNote>{error}</ErrorNote>}
      {loading && !data ? <div className="flex flex-col gap-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-28 w-full" />)}</div> : data && (
        <>
          <p className="text-[13px] text-muted-foreground">{fmtDate(data.period.from)} – {fmtDate(data.period.to)} · figures are counted from VoilaMark records; nothing is estimated.</p>
          <Trend series={data.series} />
          <Section title="Marketing" figures={[['Posts created', data.marketing.created], ['Approved', data.marketing.approved], ['Published on LinkedIn', data.marketing.published], ['Scheduled now', data.marketing.scheduled], ['Failed or unconfirmed', data.marketing.failed]]}>
            <p className="text-[13px] text-muted-foreground">{data.marketing.engagement ? `LinkedIn engagement on ${data.marketing.engagement.posts} posts: ${fmtNumber(data.marketing.engagement.likes)} reactions, ${fmtNumber(data.marketing.engagement.comments)} comments.` : 'Engagement figures appear when LinkedIn grants read access for the connected page (Community Management API). Member profiles do not expose them.'}</p>
          </Section>
          <Section title="Inbound leads" figures={[['Form submissions', data.inbound.submissions], ['Qualified enquiries', data.inbound.qualified], ['Conversion', data.inbound.submissions ? `${Math.round((data.inbound.qualified / data.inbound.submissions) * 100)}%` : '—']]}>
            {data.inbound.byForm.length > 0 && <Rows head={['Form and campaign', 'Submissions']} rows={data.inbound.byForm.map((f: any) => [<span key="n">{f.name}{f.campaign ? <span className="text-muted-foreground"> · {f.campaign}</span> : null}</span>, f.count])} />}
          </Section>
          <Section title="Outbound leads" figures={[['Prospects discovered', data.outbound.discovered], ['Verified', data.outbound.verified], ['Emails sent', data.outbound.sent], ['Replies', data.outbound.replies], ['Interested leads', data.outbound.interested]]} />
          <Section title="Sales" figures={[['Meetings', data.sales.meetings], ['Proposals', data.sales.proposals], ['Deals won', data.sales.won], ['Deals lost', data.sales.lost], ['Revenue recorded', fmtMoney(data.sales.revenue)]]} />
          <Section title="AI and usage" figures={[['Credits used', data.ai.credits], ...(portal ? [] : [['Provider cost', fmtUsd(data.ai.costUsd ?? 0)]] as Array<[string, any]>), ...(data.ai.allowance ? [['Credits left this month', Math.max(0, data.ai.allowance.credits - data.ai.allowance.creditsUsed)]] as Array<[string, any]> : []), ...(!portal && data.ai.allowance ? [['AI budget left', fmtUsd(Math.max(0, data.ai.allowance.aiBudgetUsd - data.ai.allowance.aiSpendUsd))]] as Array<[string, any]> : [])]}>
            {data.ai.byKind.length > 0 && <Rows head={['Operation', 'Count', 'Credits', ...(portal ? [] : ['Provider cost'])]} rows={data.ai.byKind.map((k: any) => [KIND[k.kind] ?? k.kind, k.units, k.credits, ...(portal ? [] : [fmtUsd(k.costUsd)])])} />}
            {!customerId && !portal && <p className="mt-2 text-[12.5px] text-muted-foreground">Choose a customer to see its monthly allowance.</p>}
          </Section>
        </>
      )}
    </div>
  );
}

function Section({ title, figures, children }: { title: string; figures: Array<[string, ReactNode]>; children?: ReactNode }) {
  return (
    <section className="surface break-inside-avoid">
      <h2 className="border-b border-border px-5 py-3 t-section">{title}</h2>
      <div className={cx('grid grid-cols-2 sm:grid-cols-3', figures.length >= 5 ? 'lg:grid-cols-5' : figures.length === 4 ? 'lg:grid-cols-4' : 'lg:grid-cols-3')}>
        {figures.map(([l, v], i) => (
          <div key={l} className={cx('border-border px-5 py-3.5', i > 0 && 'lg:border-l', 'max-lg:border-b')}>
            <p className="text-[12.5px] text-muted-foreground">{l}</p>
            <p className="text-[22px] font-bold tracking-[-0.01em] tabular">{typeof v === 'number' ? fmtNumber(v) : v}</p>
          </div>
        ))}
      </div>
      {children && <div className="border-t border-border px-5 py-3.5">{children}</div>}
    </section>
  );
}

function Rows({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <table className="w-full text-[13px]">
      <thead><tr>{head.map((h, i) => <th key={h} className={cx('pb-1.5 text-[12px] font-semibold text-muted-foreground', i ? 'text-right' : 'text-left')}>{h}</th>)}</tr></thead>
      <tbody>{rows.map((r, i) => <tr key={i} className="border-t border-border">{r.map((c, j) => <td key={j} className={cx('py-1.5', j ? 'text-right tabular' : '')}>{c}</td>)}</tr>)}</tbody>
    </table>
  );
}

function Trend({ series }: { series: Array<{ week: string; enquiries: number; published: number }> }) {
  const max = Math.max(1, ...series.flatMap((s) => [s.enquiries, s.published]));
  const total = series.reduce((t, s) => t + s.enquiries + s.published, 0);
  return (
    <section className="surface px-5 py-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="t-section">Weekly activity</h2>
        <div className="flex gap-4 text-[12.5px] text-muted-foreground"><span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-chart1" />Enquiries</span><span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-chart2" />Posts published</span></div>
      </div>
      {!total ? <p className="py-6 text-center text-[13px] text-muted-foreground">No enquiries or published posts in this period yet.</p> : (
        <div className="flex h-36 items-end gap-1.5" role="img" aria-label="Weekly enquiries and published posts">
          {series.map((s) => (
            <div key={s.week} className="flex h-full min-w-0 flex-1 flex-col justify-end gap-1" title={`Week of ${fmtDate(s.week)}: ${s.enquiries} enquiries, ${s.published} posts`}>
              <div className="flex flex-1 items-end justify-center gap-[3px]">
                <span className="w-full max-w-[14px] rounded-t-[3px] bg-chart1" style={{ height: `${(s.enquiries / max) * 100}%`, minHeight: s.enquiries ? 3 : 0 }} />
                <span className="w-full max-w-[14px] rounded-t-[3px] bg-chart2" style={{ height: `${(s.published / max) * 100}%`, minHeight: s.published ? 3 : 0 }} />
              </div>
              <span className="truncate text-center text-[10.5px] text-muted-foreground">{new Date(s.week).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
