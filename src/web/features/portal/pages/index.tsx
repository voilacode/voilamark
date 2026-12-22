/**
 * Customer overview: what needs the customer's attention, and what their marketing produced.
 */
import { Link } from 'react-router-dom';
import { CheckCircle2, ChevronRight, CalendarClock, ImageIcon } from 'lucide-react';
import { PortalPage } from '../../../shared/layout/AppShell';
import { useSession } from '../../../shared/lib/session';
import { useApi } from '../../../shared/lib/useApi';
import { Status, cx } from '../../../shared/ui/core';
import { Skeleton } from '../../../shared/ui/skeleton';
import { fmtDate, fmtMoney, fmtTime, timeAgo } from '../../../shared/lib/format';
import { STAGE_UI } from '../../../shared/components/crm';

export default function PortalOverviewPage() {
  return <PortalPage title="Overview"><Overview /></PortalPage>;
}

function Overview() {
  const { user, customer } = useSession();
  const { data } = useApi<any>('/dashboard/portal', { pollMs: 60_000 });
  const m = data?.metrics;
  const waiting: Array<{ label: string; count: number; to: string }> = m ? [
    { label: 'Posts waiting for your approval', count: m.approvals, to: '/portal/content' },
    { label: 'New enquiries to answer', count: m.newEnquiries, to: '/portal/leads' },
    { label: 'Replies waiting in your inbox', count: m.awaiting, to: '/portal/inbox' },
  ].filter((x) => x.count > 0) : [];
  return (
    <>
      <div className="mb-6">
        <p className="text-[13px] text-muted-foreground">{new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
        <h1 className="t-display mt-0.5">{customer?.name}</h1>
        <p className="mt-1 text-[14px] text-muted-foreground">Hello {user?.name.split(' ')[0]}. Here is where your marketing stands.</p>
      </div>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="flex min-w-0 flex-col gap-6">
          <section className="surface">
            <h2 className="border-b border-border px-5 py-3 t-section">Waiting for you</h2>
            {!data ? <div className="p-5"><Skeleton className="h-5 w-1/2" /></div> : !waiting.length ? <p className="flex items-center gap-2 px-5 py-4 text-[13.5px] text-muted-foreground"><CheckCircle2 className="size-4 text-success" />Nothing needs you right now.</p> : waiting.map((w) => (
              <Link key={w.label} to={w.to} className="flex items-center gap-3 border-b border-border px-5 py-3.5 last:border-b-0 hover:bg-muted/60">
                <span className="flex size-8 items-center justify-center rounded-full bg-primary text-[13px] font-bold text-primary-foreground tabular">{w.count}</span>
                <span className="flex-1 text-[14px] font-medium">{w.label}</span><ChevronRight className="size-4 text-muted-foreground" />
              </Link>
            ))}
          </section>
          <section className="surface grid grid-cols-2 sm:grid-cols-4">
            {[['Posts published · 30 days', m?.published30], ['Scheduled · 7 days', m?.scheduled], ['Qualified leads', m?.qualified], ['Won · 90 days', m ? `${m.won90} · ${fmtMoney(m.wonValue90)}` : undefined]].map(([l, v], i) => (
              <div key={l as string} className={cx('px-5 py-4', i > 0 && 'sm:border-l', i > 1 && 'max-sm:border-t', i % 2 === 1 && 'max-sm:border-l', 'border-border')}>
                <p className="text-[12.5px] text-muted-foreground">{l}</p>
                {v === undefined ? <Skeleton className="mt-1 h-7 w-12" /> : <p className="text-[22px] font-bold tabular">{v}</p>}
              </div>
            ))}
          </section>
          <section>
            <div className="mb-2 flex items-center justify-between"><h2 className="t-section">Active leads</h2><Link to="/portal/leads?tab=all" className="text-[12.5px] font-semibold text-primary hover:underline">All leads</Link></div>
            <div className="surface">
              {data && !data.leads.length && <p className="px-5 py-5 text-[13.5px] text-muted-foreground">Enquiries from your forms and interested replies to outreach appear here.</p>}
              {data?.leads.map((l: any) => (
                <Link key={l.id} to={`/portal/leads?tab=all&lead=${l.id}`} className="flex items-center gap-3 border-b border-border px-5 py-3 last:border-b-0 hover:bg-muted/60">
                  <div className="min-w-0 flex-1"><p className="truncate text-[13.5px] font-semibold">{l.name}{l.company ? <span className="font-normal text-muted-foreground"> · {l.company}</span> : null}</p><p className="truncate text-[12.5px] text-muted-foreground">{l.requirement ?? l.aiCategory ?? '—'}</p></div>
                  <Status tone={STAGE_UI[l.stage].tone}>{STAGE_UI[l.stage].label}</Status>
                </Link>
              ))}
            </div>
          </section>
        </div>
        <div className="flex min-w-0 flex-col gap-6">
          <section>
            <h2 className="t-section mb-2">Coming up on LinkedIn</h2>
            <div className="surface">
              {data && !data.upcoming.length && <p className="px-4 py-4 text-[13px] text-muted-foreground">No posts scheduled or waiting for approval.</p>}
              {data?.upcoming.map((u: any) => (
                <Link key={u.id} to={`/portal/content?item=${u.id}`} className="flex items-center gap-3 border-b border-border px-4 py-3 last:border-b-0 hover:bg-muted/60">
                  <span className="flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-md bg-muted">{u.thumbUrl ? <img src={u.thumbUrl} alt="" className="size-full object-cover" /> : <ImageIcon className="size-4 text-muted-foreground" />}</span>
                  <span className="min-w-0 flex-1"><span className="block truncate text-[13.5px] font-semibold">{u.title}</span><span className="block text-[12.5px] text-muted-foreground">{u.status === 'IN_REVIEW' ? 'Waiting for your approval' : `Publishes ${fmtDate(u.scheduledAt, true)}`}</span></span>
                </Link>
              ))}
            </div>
          </section>
          <section>
            <h2 className="t-section mb-2">Meetings</h2>
            <div className="surface">
              {data && !data.meetings.length && <p className="px-4 py-4 text-[13px] text-muted-foreground">No meetings in the next two weeks.</p>}
              {data?.meetings.map((mt: any) => (
                <div key={mt.id} className="flex items-center gap-3 border-b border-border px-4 py-3 last:border-b-0"><CalendarClock className="size-4 text-primary" /><div className="min-w-0"><p className="truncate text-[13.5px] font-semibold">{mt.title}</p><p className="text-[12.5px] text-muted-foreground">{fmtDate(mt.dueAt)} · {fmtTime(mt.dueAt)}</p></div></div>
              ))}
            </div>
          </section>
          <p className="text-[12px] text-muted-foreground">Updated {timeAgo(new Date())}. Your Voilacode team manages content, outreach and verification; you approve and close.</p>
        </div>
      </div>
    </>
  );
}
