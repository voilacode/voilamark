import { lazy, Suspense, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { PenLine, Clock, CheckCircle2, AlertTriangle, ImageIcon, Upload } from 'lucide-react';
import { AgencyPage, ChooseCustomer } from '../../../shared/layout/AppShell';
import { useScope } from '../../../shared/layout/scope';
import { PageHeader } from '../../../shared/layout/PageHeader';
import { useApi } from '../../../shared/lib/useApi';
import { qs, api } from '../../../shared/lib/api';
import { Button, Empty, ErrorNote, Status, Tabs, cx } from '../../../shared/ui/core';
import { DataTable, type Column } from '../../../shared/ui/table';
import { RowsSkeleton, PageSkeleton } from '../../../shared/ui/skeleton';
import { LinkedInPreview } from '../../../shared/ui/LinkedInPreview';
import { CreatePanel, FORMATS } from '../components/CreatePanel';
import { STATUS_UI } from '../components/status';
import { fmtDate, timeAgo } from '../../../shared/lib/format';
import { useToast } from '../../../shared/ui/toast';

const CalendarView = lazy(() => import('../components/CalendarView'));
const FormsPanel = lazy(() => import('../components/FormsPanel'));

type Tab = 'create' | 'library' | 'calendar' | 'approvals' | 'assets' | 'forms';

export default function MarketingPage() {
  return <AgencyPage title="Marketing"><Marketing /></AgencyPage>;
}

function Marketing() {
  const { customer, customerId, loading } = useScope();
  const [params, setParams] = useSearchParams();
  const tab = ((params.get('create') ? 'create' : params.get('tab')) as Tab) || 'library';
  const setTab = (t: Tab) => { const p = new URLSearchParams(params); p.delete('create'); p.set('tab', t); setParams(p); };
  const { data: counts } = useApi<any>(`/content${qs({ customerId, status: 'IN_REVIEW,FAILED,UNCERTAIN', limit: 100 })}`);
  const review = counts?.items?.filter((i: any) => i.status === 'IN_REVIEW').length ?? 0;
  const problems = counts?.items?.filter((i: any) => i.status !== 'IN_REVIEW').length ?? 0;

  const needsCustomer = ['create', 'assets', 'forms'].includes(tab) && !customerId;
  return (
    <>
      <PageHeader title="Marketing" description={customer ? `${customer.name} · content, calendar, approvals and brand assets` : 'All customers · content, calendar and approvals'}
        actions={tab !== 'create' && <Button variant="primary" icon={<PenLine className="size-4" />} onClick={() => setTab('create')}>Create</Button>} />
      <Tabs value={tab} onChange={setTab} className="mb-5" items={[
        { value: 'create', label: 'Create' }, { value: 'library', label: 'Content' }, { value: 'calendar', label: 'Calendar', count: problems || null },
        { value: 'approvals', label: 'Approvals', count: review }, { value: 'assets', label: 'Brand assets' }, { value: 'forms', label: 'Enquiry forms' },
      ]} />
      {needsCustomer ? (!loading && <ChooseCustomer purpose="Content, assets and forms are created for one customer at a time." />) : (
        <Suspense fallback={<PageSkeleton />}>
          {tab === 'create' && customer && <CreatePanel customer={customer} />}
          {tab === 'library' && <Library customerId={customerId} />}
          {tab === 'calendar' && <CalendarView customerId={customerId} />}
          {tab === 'approvals' && <Approvals customerId={customerId} />}
          {tab === 'assets' && customerId && <Assets customerId={customerId} />}
          {tab === 'forms' && customer && <FormsPanel customer={customer} />}
        </Suspense>
      )}
    </>
  );
}

function Library({ customerId }: { customerId: string | null }) {
  const navigate = useNavigate();
  const { data, loading, error, reload } = useApi<any>(`/content${qs({ customerId })}`);
  const fmt = (t: string) => FORMATS.find((f) => f.type === t)?.label ?? t;
  const cols: Column<any>[] = [
    { key: 'post', header: 'Post', cell: (r) => (
      <span className="flex items-center gap-3">
        <span className="flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border bg-muted">{r.thumbUrl ? <img src={r.thumbUrl} alt="" className="size-full object-cover" /> : <ImageIcon className="size-4 text-muted-foreground" />}</span>
        <span className="min-w-0"><span className="block truncate font-semibold">{r.title}</span><span className="block max-w-[520px] truncate text-[12.5px] text-muted-foreground">{r.caption?.slice(0, 110) || 'No caption yet'}</span></span>
      </span>
    ) },
    ...(!customerId ? [{ key: 'cust', header: 'Customer', hideBelow: 'lg' as const, cell: (r: any) => <span className="text-muted-foreground">{r.customerName}</span> }] : []),
    { key: 'type', header: 'Format', hideBelow: 'md', cell: (r) => <span className="text-muted-foreground">{fmt(r.type)}</span> },
    { key: 'when', header: 'Date', hideBelow: 'md', cell: (r) => <span className="tabular text-muted-foreground">{r.publishedAt ? fmtDate(r.publishedAt, true) : r.scheduledAt ? fmtDate(r.scheduledAt, true) : timeAgo(r.updatedAt)}</span> },
    { key: 'status', header: 'Status', cell: (r) => <Status tone={STATUS_UI[r.status]?.tone}>{STATUS_UI[r.status]?.label}</Status> },
  ];
  if (error) return <ErrorNote onRetry={reload}>{error}</ErrorNote>;
  return (
    <div className="surface overflow-hidden">
      {loading && !data ? <RowsSkeleton /> : <DataTable rows={data?.items ?? []} columns={cols} onRowClick={(r) => navigate(`/marketing/post/${r.id}?customer=${r.customerId}`)}
        empty={<Empty icon={<PenLine className="size-4" />} title="No content yet">Start with “Create” to draft posts from the customer’s brand profile.</Empty>} />}
    </div>
  );
}

function Approvals({ customerId }: { customerId: string | null }) {
  const navigate = useNavigate();
  const { data, loading } = useApi<any>(`/content${qs({ customerId, status: 'IN_REVIEW,CHANGES_REQUESTED' })}`);
  if (loading && !data) return <RowsSkeleton />;
  const items = data?.items ?? [];
  if (!items.length) return <div className="surface"><Empty icon={<CheckCircle2 className="size-4" />} title="Nothing waiting for approval">Posts sent to the customer for approval appear here until they decide.</Empty></div>;
  return (
    <div className="grid gap-5 md:grid-cols-2 2xl:grid-cols-3">
      {items.map((it: any) => (
        <button key={it.id} onClick={() => navigate(`/marketing/post/${it.id}?customer=${it.customerId}`)} className="flex flex-col gap-2 text-left">
          <div className="flex items-center justify-between gap-2 text-[12.5px]">
            <span className="flex items-center gap-1.5 font-semibold">{it.status === 'IN_REVIEW' ? <Clock className="size-3.5 text-warning" /> : <AlertTriangle className="size-3.5 text-error" />}{STATUS_UI[it.status].label}</span>
            <span className="text-muted-foreground">{it.customerName} · {timeAgo(it.updatedAt)}</span>
          </div>
          <div className="pointer-events-none"><LinkedInPreview compact links={false} author={it.customerName} caption={it.caption} hashtags={it.hashtags} mediaUrl={it.thumbUrl} /></div>
        </button>
      ))}
    </div>
  );
}

function Assets({ customerId }: { customerId: string }) {
  const { data, reload } = useApi<any>(`/assets?customerId=${customerId}&kind=LOGO,IMAGE,GENERATED_IMAGE,RENDER,REFERENCE,VIDEO`);
  const toast = useToast();
  const file = useRef<HTMLInputElement>(null);
  const upload = async (f: File) => {
    const fd = new FormData(); fd.append('customerId', customerId); fd.append('kind', 'IMAGE'); fd.append('file', f);
    try { await api.post('/assets', fd); reload(); toast.success('Image uploaded'); } catch (e: any) { toast.error('Upload failed', e.message); }
  };
  const groups: Array<[string, string[]]> = [['Logos', ['LOGO']], ['Finished designs and videos', ['RENDER', 'VIDEO']], ['AI images', ['GENERATED_IMAGE']], ['Uploaded photos', ['IMAGE', 'REFERENCE']]];
  return (
    <div className="flex flex-col gap-6">
      <div className="flex justify-end"><Button icon={<Upload className="size-4" />} onClick={() => file.current?.click()}>Upload photo</Button><input ref={file} type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} /></div>
      {groups.map(([label, kinds]) => {
        const items = (data?.assets ?? []).filter((a: any) => kinds.includes(a.kind) && !a.meta?.poster);
        return (
          <section key={label}>
            <h3 className="t-section mb-2">{label} <span className="font-normal text-muted-foreground">{items.length || ''}</span></h3>
            {!items.length ? <p className="text-[13px] text-muted-foreground">None yet.</p> : (
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8">
                {items.map((a: any) => (
                  <a key={a.id} href={`${a.url}?download=1`} title={`${a.name} · download`} className={cx('group relative aspect-square overflow-hidden rounded-md border border-border bg-muted', a.kind === 'LOGO' && 'bg-card p-3')}>
                    {a.mime.startsWith('video/') ? <video src={a.url} className="size-full object-cover" muted /> : <img src={a.url} alt={a.name} className={cx('size-full', a.kind === 'LOGO' ? 'object-contain' : 'object-cover')} loading="lazy" />}
                    <span className="absolute inset-x-0 bottom-0 truncate bg-black/55 px-1.5 py-0.5 text-[11px] text-white opacity-0 group-hover:opacity-100">{a.name}</span>
                  </a>
                ))}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
