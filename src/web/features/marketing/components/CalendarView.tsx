/**
 * Content calendar: month and week views with thumbnails of the actual scheduled posts,
 * plus a rail of approved posts that are ready to be scheduled.
 */
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronLeft, ChevronRight, ImageIcon, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { useApi } from '../../../shared/lib/useApi';
import { qs } from '../../../shared/lib/api';
import { Button, IconButton, Segmented, Status, cx } from '../../../shared/ui/core';
import { fmtTime } from '../../../shared/lib/format';
import { STATUS_UI } from './status';

const DAY = 86400_000;
const startOfWeek = (d: Date) => { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

export default function CalendarView({ customerId }: { customerId: string | null }) {
  const [view, setView] = useState<'month' | 'week'>('month');
  const [anchor, setAnchor] = useState(() => new Date());
  const navigate = useNavigate();

  const range = useMemo(() => {
    if (view === 'week') { const s = startOfWeek(anchor); return { from: s, to: new Date(s.getTime() + 7 * DAY) }; }
    const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
    const s = startOfWeek(first);
    const last = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0);
    const e = new Date(startOfWeek(last).getTime() + 7 * DAY);
    return { from: s, to: e };
  }, [view, anchor]);

  const { data } = useApi<any>(`/content${qs({ customerId, from: range.from.toISOString(), to: range.to.toISOString(), status: 'SCHEDULED,PUBLISHING,PUBLISHED,FAILED,UNCERTAIN' })}`, { pollMs: 30_000 });
  const { data: ready } = useApi<any>(`/content${qs({ customerId, status: 'APPROVED' })}`);
  const items: any[] = data?.items ?? [];
  const when = (i: any) => new Date(i.publishedAt ?? i.scheduledAt);
  const days = Array.from({ length: Math.round((range.to.getTime() - range.from.getTime()) / DAY) }, (_, i) => new Date(range.from.getTime() + i * DAY));
  const step = (dir: number) => setAnchor((a) => (view === 'week' ? new Date(a.getTime() + dir * 7 * DAY) : new Date(a.getFullYear(), a.getMonth() + dir, 1)));
  const open = (i: any) => navigate(`/marketing/post/${i.id}?customer=${i.customerId}`);
  const today = new Date();
  const label = view === 'month' ? anchor.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }) : `${range.from.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} – ${new Date(range.to.getTime() - DAY).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}`;

  return (
    <div className="grid min-w-0 grid-cols-1 gap-5 2xl:grid-cols-[minmax(0,1fr)_300px]">
      <div className="surface min-w-0 overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2.5">
          <IconButton label="Previous" onClick={() => step(-1)}><ChevronLeft className="size-4" /></IconButton>
          <IconButton label="Next" onClick={() => step(1)}><ChevronRight className="size-4" /></IconButton>
          <p className="t-section">{label}</p>
          <Button size="xs" variant="ghost" onClick={() => setAnchor(new Date())}>Today</Button>
          <div className="ml-auto"><Segmented value={view} onChange={setView} items={[{ value: 'week', label: 'Week' }, { value: 'month', label: 'Month' }]} /></div>
        </div>
        <div className="overflow-x-auto scrollbar-thin">
          <div className="min-w-[700px]">
            <div className="grid grid-cols-7 border-b border-border bg-muted/40 text-[11.5px] font-semibold text-muted-foreground">
              {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <div key={d} className="px-2 py-1.5">{d}</div>)}
            </div>
            <div className={cx('grid grid-cols-7', view === 'month' ? 'auto-rows-[minmax(118px,1fr)]' : 'auto-rows-[minmax(420px,1fr)]')}>
              {days.map((d, idx) => {
                const list = items.filter((i) => sameDay(when(i), d)).sort((a, b) => when(a).getTime() - when(b).getTime());
                const out = view === 'month' && d.getMonth() !== anchor.getMonth();
                return (
                  <div key={idx} className={cx('min-w-0 border-b border-r border-border p-1.5 [&:nth-child(7n)]:border-r-0', out && 'bg-muted/30')}>
                    <div className={cx('mb-1 flex size-6 items-center justify-center rounded-full text-[12px] font-semibold tabular', sameDay(d, today) ? 'bg-primary text-primary-foreground' : out ? 'text-muted-foreground/60' : 'text-muted-foreground')}>{d.getDate()}</div>
                    <div className="flex flex-col gap-1">
                      {list.slice(0, view === 'month' ? 3 : 20).map((i) => view === 'month' ? (
                        <button key={i.id} onClick={() => open(i)} title={`${i.title} · ${STATUS_UI[i.status].label}`} className="flex items-center gap-1.5 rounded-[5px] border border-border bg-card p-1 text-left hover:border-primary/40 hover:shadow-sm">
                          <Thumb url={i.thumbUrl} size="size-7" />
                          <span className="min-w-0 flex-1"><span className="block truncate text-[11.5px] font-semibold">{i.title}</span><span className="flex items-center gap-1 text-[11px] text-muted-foreground tabular"><StatusDot s={i.status} />{fmtTime(when(i))}</span></span>
                        </button>
                      ) : (
                        <button key={i.id} onClick={() => open(i)} className="overflow-hidden rounded-md border border-border bg-card text-left hover:border-primary/40 hover:shadow-sm">
                          <Thumb url={i.thumbUrl} size="aspect-square w-full" />
                          <div className="p-1.5"><p className="flex items-center gap-1 text-[11px] text-muted-foreground tabular"><StatusDot s={i.status} />{fmtTime(when(i))}</p><p className="line-clamp-2 text-[12px] font-semibold leading-tight">{i.title}</p>{!customerId && <p className="truncate text-[11px] text-muted-foreground">{i.customerName}</p>}</div>
                        </button>
                      ))}
                      {view === 'month' && list.length > 3 && <button onClick={() => { setView('week'); setAnchor(d); }} className="text-left text-[11.5px] font-semibold text-primary">+{list.length - 3} more</button>}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
      <aside className="surface self-start">
        <div className="border-b border-border px-4 py-3"><p className="t-section">Ready to schedule</p><p className="text-[12.5px] text-muted-foreground">Approved by the customer</p></div>
        <div className="max-h-[560px] overflow-y-auto scrollbar-thin">
          {!ready?.items?.length && <p className="px-4 py-5 text-[13px] text-muted-foreground">No approved posts waiting.</p>}
          {ready?.items?.map((i: any) => (
            <button key={i.id} onClick={() => open(i)} className="flex w-full items-center gap-2.5 border-b border-border px-4 py-2.5 text-left last:border-b-0 hover:bg-muted/60">
              <Thumb url={i.thumbUrl} size="size-10" />
              <span className="min-w-0 flex-1"><span className="block truncate text-[13px] font-semibold">{i.title}</span><span className="block truncate text-[12px] text-muted-foreground">{i.customerName}</span></span>
              <Status tone="success" dot={false}>Approved</Status>
            </button>
          ))}
        </div>
      </aside>
    </div>
  );
}

function Thumb({ url, size }: { url?: string | null; size: string }) {
  return <span className={cx('flex shrink-0 items-center justify-center overflow-hidden rounded-[4px] bg-muted', size)}>{url ? <img src={url} alt="" className="size-full object-cover" loading="lazy" /> : <ImageIcon className="size-3.5 text-muted-foreground" />}</span>;
}

function StatusDot({ s }: { s: string }) {
  if (s === 'PUBLISHED') return <CheckCircle2 className="size-3 text-success" />;
  if (s === 'FAILED' || s === 'UNCERTAIN') return <AlertTriangle className="size-3 text-error" />;
  return <span className="size-1.5 rounded-full bg-primary" />;
}
