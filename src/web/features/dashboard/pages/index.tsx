import { Link, useNavigate } from 'react-router-dom';
import { PenLine, Radar, Send, Inbox as InboxIcon, ChevronRight, CalendarClock, AlertTriangle, CheckCircle2, ArrowUpRight } from 'lucide-react';
import { AgencyPage } from '../../../shared/layout/AppShell';
import { useScope } from '../../../shared/layout/scope';
import { PageHeader } from '../../../shared/layout/PageHeader';
import { useApi } from '../../../shared/lib/useApi';
import { qs } from '../../../shared/lib/api';
import { Button, Empty, ErrorNote, Status, cx } from '../../../shared/ui/core';
import { Skeleton } from '../../../shared/ui/skeleton';
import { fmtDate, fmtTime, timeAgo } from '../../../shared/lib/format';
import { activityText } from '../../../shared/lib/activity';
import { useSession } from '../../../shared/lib/session';

export default function DashboardPage() {
  return <AgencyPage title="Dashboard"><Dashboard /></AgencyPage>;
}

function Dashboard() {
  const { customerId, customer } = useScope();
  const { user } = useSession();
  const { data, error, loading, reload } = useApi<any>(`/dashboard/agency${qs({ customerId })}`, { pollMs: 60_000 });
  const navigate = useNavigate();
  const keep = customerId ? `customer=${customerId}` : '';
  const go = (path: string) => navigate(path + (keep ? (path.includes('?') ? '&' : '?') + keep : ''));
  const m = data?.metrics;

  const metrics: Array<{ key: string; label: string; value?: number; to: string }> = [
    { key: 'activeCustomers', label: 'Active customers', value: m?.activeCustomers, to: '/customers' },
    { key: 'scheduled', label: 'Scheduled · 7 days', value: m?.scheduled, to: '/marketing?tab=calendar' },
    { key: 'newEnquiries', label: 'New enquiries · 7 days', value: m?.newEnquiries, to: '/crm?view=enquiries' },
    { key: 'qualified', label: 'Qualified leads', value: m?.qualified, to: '/crm' },
    { key: 'awaiting', label: 'Awaiting reply', value: m?.awaiting, to: '/inbox' },
    { key: 'approvals', label: 'Pending approvals', value: m?.approvals, to: '/marketing?tab=approvals' },
    { key: 'meetings', label: 'Meetings · 14 days', value: m?.meetings, to: '/crm' },
  ];

  return (
    <>
      <PageHeader
        title={customer ? customer.name : `Good to see you, ${user?.name.split(' ')[0]}`}
        description={new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}
        actions={
          <>
            <Button size="md" variant="ghost" className="hidden md:inline-flex" icon={<Radar className="size-4" />} onClick={() => go('/lead-finder')}>Find prospects</Button>
            <Button size="md" variant="ghost" className="hidden md:inline-flex" icon={<Send className="size-4" />} onClick={() => go('/campaigns/new')}>Create campaign</Button>
            <Button size="md" variant="ghost" className="hidden lg:inline-flex" icon={<InboxIcon className="size-4" />} onClick={() => go('/crm?view=enquiries')}>Review enquiries</Button>
            <Button size="md" variant="primary" icon={<PenLine className="size-4" />} onClick={() => go('/marketing?create=1')}>Create a post</Button>
          </>
        }
      />

      {error && <ErrorNote onRetry={reload}>{error}</ErrorNote>}

      <section aria-label="Key numbers" className="surface grid grid-cols-2 overflow-hidden sm:grid-cols-4 xl:grid-cols-7">
        {metrics.map((x, i) => (
          <Link key={x.key} to={x.to + (keep ? (x.to.includes('?') ? '&' : '?') + keep : '')}
            className={cx('group flex flex-col gap-1 border-border px-4 py-3.5 transition-colors hover:bg-muted/60', i > 0 && 'border-l', 'max-sm:[&:nth-child(odd)]:border-l-0 max-sm:border-t max-sm:first:border-t-0 max-sm:[&:nth-child(2)]:border-t-0', 'sm:max-xl:[&:nth-child(4n+1)]:border-l-0 sm:max-xl:[&:nth-child(n+5)]:border-t')}>
            <span className="text-[12px] font-medium text-muted-foreground">{x.label}</span>
            {loading && !data ? <Skeleton className="h-7 w-10" /> : <span className="text-[24px] font-bold leading-7 tracking-[-0.02em] tabular">{x.value ?? 0}</span>}
          </Link>
        ))}
      </section>

      <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex min-w-0 flex-col gap-6">
          <section>
            <SectionTitle>Needs attention</SectionTitle>
            <div className="surface divide-y divide-border">
              {loading && !data && <div className="p-4"><Skeleton className="h-4 w-2/3" /></div>}
              {data && !data.attention.length && (
                <div className="flex items-center gap-2.5 px-4 py-3.5 text-[13.5px] text-muted-foreground"><CheckCircle2 className="size-4 text-success" /> Nothing is waiting on the team right now.</div>
              )}
              {data?.attention.map((t: any, i: number) => (
                <Link key={i} to={t.link + (keep && !t.link.includes('customer') ? (t.link.includes('?') ? '&' : '?') + keep : '')} className="flex items-center gap-3 px-4 py-3 hover:bg-muted/60">
                  <span className={cx('flex size-7 items-center justify-center rounded-md', ['failed', 'connection', 'overdue'].includes(t.kind) ? 'bg-error-soft text-error' : 'bg-soft text-primary')}>
                    {['failed', 'connection', 'overdue'].includes(t.kind) ? <AlertTriangle className="size-3.5" /> : <ChevronRight className="size-3.5" />}
                  </span>
                  <span className="flex-1 text-[13.5px] font-medium">{t.label}</span>
                  <span className="text-[13px] font-semibold tabular text-muted-foreground">{t.count}</span>
                </Link>
              ))}
            </div>
          </section>

          <section>
            <SectionTitle action={<Link to={`/crm?view=enquiries${keep ? '&' + keep : ''}`} className="text-[12.5px] font-semibold text-primary hover:underline">All enquiries</Link>}>Latest enquiries</SectionTitle>
            <div className="surface">
              {data && !data.enquiries.length && <Empty title="No enquiries yet">Enquiries from branded forms on LinkedIn posts appear here the moment a visitor submits them.</Empty>}
              {data?.enquiries.map((e: any) => (
                <Link key={e.id} to={`/crm?lead=${e.id}&customer=${e.customerId}`} className="flex items-start gap-3 border-b border-border px-4 py-3 last:border-b-0 hover:bg-muted/60">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-[13.5px] font-semibold">{e.name}</span>
                      {e.company && <span className="truncate text-[13px] text-muted-foreground">· {e.company}</span>}
                    </div>
                    <p className="mt-0.5 line-clamp-1 text-[13px] text-muted-foreground">{e.requirement || 'No requirement given'}</p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    {e.stage === 'NEW_ENQUIRY' ? <Status tone="info">New</Status> : <Status tone="success">Qualified</Status>}
                    <span className="text-[12px] text-muted-foreground">{!customerId && e.customer ? `${e.customer} · ` : ''}{timeAgo(e.createdAt)}</span>
                  </div>
                </Link>
              ))}
            </div>
          </section>
        </div>

        <div className="flex min-w-0 flex-col gap-6">
          <section>
            <SectionTitle>Upcoming meetings</SectionTitle>
            <div className="surface">
              {data && !data.meetings.length && <p className="px-4 py-4 text-[13px] text-muted-foreground">No meetings booked in the next two weeks.</p>}
              {data?.meetings.map((mt: any) => (
                <div key={mt.id} className="flex items-center gap-3 border-b border-border px-4 py-3 last:border-b-0">
                  <div className="flex w-11 shrink-0 flex-col items-center rounded-md border border-border py-1">
                    <span className="text-[10.5px] font-semibold uppercase text-muted-foreground">{new Date(mt.dueAt).toLocaleDateString('en-IN', { month: 'short' })}</span>
                    <span className="text-[15px] font-bold leading-4 tabular">{new Date(mt.dueAt).getDate()}</span>
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-[13.5px] font-semibold">{mt.title}</p>
                    <p className="truncate text-[12.5px] text-muted-foreground"><CalendarClock className="mr-1 inline size-3" />{fmtTime(mt.dueAt)} · {mt.lead?.company || mt.lead?.name}{!customerId && mt.customer ? ` · ${mt.customer}` : ''}</p>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section>
            <SectionTitle>Activity</SectionTitle>
            <ol className="relative ml-1.5 border-l border-border pl-4">
              {data && !data.activity.length && <li className="py-1 text-[13px] text-muted-foreground">Activity from the team and the platform will appear here.</li>}
              {data?.activity.map((ev: any) => (
                <li key={ev.id} className="relative pb-3.5 last:pb-0">
                  <span className="absolute -left-[21px] top-1.5 size-2 rounded-full border-2 border-background bg-border-strong" />
                  <p className="text-[13px] leading-[1.45]">{activityText(ev)}</p>
                  <p className="text-[12px] text-muted-foreground">{!customerId && ev.customer ? `${ev.customer} · ` : ''}{timeAgo(ev.at)}</p>
                </li>
              ))}
            </ol>
          </section>
        </div>
      </div>
      <p className="mt-8 flex items-center gap-1 text-[12px] text-muted-foreground">Figures come from live records only. <Link to="/reports" className="inline-flex items-center gap-0.5 font-semibold text-primary hover:underline">Reports <ArrowUpRight className="size-3" /></Link><span className="ml-auto hidden sm:inline">Updated {fmtDate(new Date(), true)}</span></p>
    </>
  );
}

function SectionTitle({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return <div className="mb-2 flex items-center justify-between"><h2 className="t-section">{children}</h2>{action}</div>;
}
