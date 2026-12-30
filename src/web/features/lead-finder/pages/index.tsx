/**
 * Lead Finder: describe the audience, run a permitted search, review verified prospects in a
 * compact table. Every prospect links back to its public sources.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Radar, Search, ExternalLink, CheckCircle2, XCircle, CircleDashed, Clock, RefreshCw, ShieldCheck, Plus, CalendarClock, ChevronRight, Globe } from 'lucide-react';
import { AgencyPage, ChooseCustomer } from '../../../shared/layout/AppShell';
import { useScope } from '../../../shared/layout/scope';
import { PageHeader } from '../../../shared/layout/PageHeader';
import { useApi } from '../../../shared/lib/useApi';
import { api, qs } from '../../../shared/lib/api';
import { useSession } from '../../../shared/lib/session';
import { Button, Empty, ErrorNote, Field, Input, Notice, Segmented, Status, Tabs, Textarea, Select } from '../../../shared/ui/core';
import { Drawer, DrawerSection, KeyValues, Modal } from '../../../shared/ui/overlay';
import { DataTable, type Column } from '../../../shared/ui/table';
import { RowsSkeleton } from '../../../shared/ui/skeleton';
import { useToast } from '../../../shared/ui/toast';
import { fmtDate, timeAgo } from '../../../shared/lib/format';
import { SCORES, ScoreDetails, StatusCell, isVerified, relevanceReasons, type ScoreKind } from '../components/ScoreDetails';
import { FindFounders, People } from '../components/People';
import { ContactCell, LeadSummary, LeadTotals, NeedCell, isChecked, needOf, nextStepOf } from '../components/LeadInsight';

const PAGE_SIZE = 10;
const MAX_QUERIES = 3;

type Tab = 'results' | 'queue' | 'verified' | 'history' | 'schedules';

export default function LeadFinderPage() {
  return <AgencyPage title="Lead Finder"><LeadFinder /></AgencyPage>;
}

export const P_STATUS: Record<string, { label: string; tone: any }> = {
  NEW: { label: 'New', tone: 'neutral' }, VERIFYING: { label: 'Verifying', tone: 'info' }, NEEDS_VERIFICATION: { label: 'Needs verification', tone: 'warning' }, VERIFIED: { label: 'Verified', tone: 'success' },
  REJECTED: { label: 'Rejected', tone: 'neutral' }, IN_CAMPAIGN: { label: 'In campaign', tone: 'info' }, REPLIED: { label: 'Replied', tone: 'primary' }, INTERESTED: { label: 'Interested', tone: 'success' }, CONVERTED: { label: 'In CRM', tone: 'success' }, SUPPRESSED: { label: 'Unsubscribed', tone: 'neutral' },
};

function LeadFinder() {
  const { customer, customerId, loading } = useScope();
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab) || 'results';
  const setTab = (t: Tab) => { const p = new URLSearchParams(params); p.set('tab', t); setParams(p); };
  const showSearch = (id: string) => { const p = new URLSearchParams(params); p.set('search', id); p.set('tab', 'results'); setParams(p); };
  const [open, setOpen] = useState<string | null>(null);
  const { data: searches, reload: reloadSearches } = useApi<any>(customerId ? `/discovery/searches?customerId=${customerId}` : null);
  // Past results stay in the Searches tab. This tab shows only the search just started or opened, or one still running.
  const mine: any[] = searches?.searches ?? [];
  const current = mine.find((x) => x.id === params.get('search'))?.id ?? mine.find((x) => ['QUEUED', 'RUNNING'].includes(x.status))?.id ?? null;
  const { data: counts, reload: reloadCounts } = useApi<any>(customerId ? `/discovery/prospects?customerId=${customerId}&status=NEEDS_VERIFICATION,VERIFIED` : null);
  const queue = counts?.prospects?.filter((p: any) => p.status === 'NEEDS_VERIFICATION').length ?? 0;
  const verified = counts?.prospects?.filter((p: any) => p.status === 'VERIFIED').length ?? 0;

  if (!customerId) return <><PageHeader title="Lead Finder" description="Discover businesses that match a customer's audience or are asking for its services." />{!loading && <ChooseCustomer purpose="Searches use the chosen customer's audience, services and exclusions." />}</>;

  return (
    <>
      <PageHeader title="Lead Finder" description={`${customer?.name} · public, permitted sources only. Raw results are verified before they become prospects.`} />
      <Composer customerId={customerId} heading={tab === 'results' && !current ? `Who should we find for ${customer?.name ?? 'this customer'}?` : undefined} onStarted={(id) => { showSearch(id); reloadSearches(); }} />
      <Tabs value={tab} onChange={setTab} className="mb-4 mt-6" items={[
        { value: 'results', label: 'Results' }, { value: 'queue', label: 'Verification queue', count: queue }, { value: 'verified', label: 'Verified prospects', count: verified },
        { value: 'history', label: 'Searches' }, { value: 'schedules', label: 'Schedules' },
      ]} />
      {tab === 'results' && (current ? <Results searchId={current} onOpen={setOpen} onChanged={reloadCounts} /> : <div className="surface"><Empty icon={<Radar className="size-4" />} title="Start a search" action={mine.length > 0 && <Button size="sm" onClick={() => setTab('history')}>See past searches</Button>}>Describe who you want to find above. Results come with their sources, and nothing is treated as a lead until it is verified.</Empty></div>)}
      {tab === 'queue' && <ProspectTable customerId={customerId} status="NEEDS_VERIFICATION" onOpen={setOpen} empty="Nothing waits for verification." />}
      {tab === 'verified' && <ProspectTable customerId={customerId} status="VERIFIED,IN_CAMPAIGN,REPLIED,INTERESTED,CONVERTED" onOpen={setOpen} empty="Verified prospects with checked business emails appear here." />}
      {tab === 'history' && <History searches={searches?.searches ?? []} onPick={showSearch} />}
      {tab === 'schedules' && <Schedules customerId={customerId} />}
      {open && <ProspectDrawer id={open} onClose={() => setOpen(null)} onChanged={() => { reloadCounts(); }} />}
    </>
  );
}

function Composer({ customerId, heading, onStarted }: { customerId: string; heading?: string; onStarted: (id: string) => void }) {
  const [mode, setMode] = useState<'GENERAL' | 'REQUIREMENT'>('REQUIREMENT');
  const [brief, setBrief] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const { data: providers } = useApi<any>('/discovery/providers');
  const serper = providers?.providers?.find((p: any) => p.id === 'serper');
  const go = async () => {
    setBusy(true); setErr(null);
    try {
      const filters = { exclusions: [], maxQueries: MAX_QUERIES, ...(mode === 'REQUIREMENT' ? { freshnessDays: 90 } : {}) };
      const r = await api.post('/discovery/searches', { customerId, mode, brief, filters });
      onStarted(r.search.id);
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <section className={`mx-auto w-full max-w-[760px] ${heading ? 'pb-4 pt-6 sm:pt-10' : ''}`}>
      {serper && !serper.approved && <div className="mb-3"><Notice tone="warning" title="Serper is not approved yet">A Super Admin enables it with a monthly budget in Settings → Integrations &amp; AI. Searches are blocked until then.</Notice></div>}
      {heading && <h2 className="mb-5 text-balance text-[25px] font-bold leading-tight tracking-[-0.025em] sm:text-[31px]">{heading}</h2>}
      {err && <div className="mb-3"><ErrorNote>{err}</ErrorNote></div>}
      <div className="rounded-2xl border border-border bg-card p-3.5 transition-colors focus-within:border-primary">
        <textarea rows={2} aria-label="Describe who you want to find" value={brief} onChange={(e) => setBrief(e.target.value)} className="block max-h-60 min-h-[66px] w-full resize-none [field-sizing:content] border-0 bg-transparent px-1.5 pb-3 pt-1 text-[16px] leading-relaxed outline-none placeholder:text-muted-foreground" placeholder={mode === 'REQUIREMENT' ? 'Find hospitals and clinic administrators in Hyderabad that may require practice management software.' : 'Find mid-sized manufacturing companies in Pune with 50–500 employees.'} />
        <div className="flex flex-wrap items-center gap-2">
          <Segmented value={mode} onChange={setMode} items={[{ value: 'REQUIREMENT', label: 'Requirement search', title: 'Businesses actively asking for these services' }, { value: 'GENERAL', label: 'General search', title: 'Businesses matching the audience' }]} />
          <Button variant="primary" className="ml-auto" loading={busy} disabled={brief.trim().length < 5} onClick={go} icon={<Search className="size-4" />}>Find prospects</Button>
        </div>
      </div>
      <p className="mt-2 px-1.5 text-[12.5px] text-muted-foreground">Up to {MAX_QUERIES} searches, each counted against the customer's monthly allowance</p>
    </section>
  );
}

function leadCols(onOpen: (id: string) => void): Column<any>[] {
  return [
    { key: 'org', header: 'Organisation', cell: (p) => (
      <button onClick={(e) => { e.stopPropagation(); onOpen(p.id); }} className="flex min-w-0 items-center gap-2.5 text-left">
        <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-muted text-[11px] font-bold uppercase text-muted-foreground">{(p.companyName || p.domain || '?').slice(0, 2)}</span>
        <span className="min-w-0"><span className="block max-w-[100px] truncate sm:max-w-[240px] font-semibold">{p.companyName || p.domain || 'Unidentified'}</span><span className="block max-w-[100px] truncate sm:max-w-[240px] text-[12px] text-muted-foreground">{p.personName ? `${p.personName}${p.personTitle ? `, ${p.personTitle}` : ''}` : p.domain ?? 'No website'}</span></span>
      </button>
    ) },
    { key: 'status', header: 'Status', hideBelow: 'md', cell: (p) => <StatusCell p={p} label={p.status === 'NEEDS_VERIFICATION' ? 'To verify' : P_STATUS[p.status]?.label ?? p.status} onOpen={onOpen} /> },
    { key: 'need', header: 'Need and next step', cell: (p) => <><NeedCell p={p} /><span className="block text-[12.5px] text-muted-foreground">{nextStepOf(p)}</span></> },
    { key: 'contact', header: 'Contact', hideBelow: 'md', cell: (p) => <ContactCell p={p} /> },
    { key: 'more', header: <span className="sr-only">Details</span>, align: 'right', cell: () => <span className="inline-flex items-center gap-1 whitespace-nowrap text-[12.5px] font-semibold text-primary"><span className="hidden sm:inline">Details</span><ChevronRight className="size-4" /></span> },
  ];
}

type ResultFilter = 'all' | 'verified' | 'review';

function Results({ searchId, onOpen, onChanged }: { searchId: string; onOpen: (id: string) => void; onChanged: () => void }) {
  const { data, reload } = useApi<any>(`/discovery/searches/${searchId}`);
  const s = data?.search;
  const running = s && ['QUEUED', 'RUNNING'].includes(s.status);
  // A check that stopped must not keep the page waiting forever.
  const pending = (data?.results ?? []).filter((r: any) => !r.prospectId);
  const verifying = pending.some((r: any) => Date.now() - Date.parse(r.createdAt) < 5 * 60_000);
  const busy = !!(running || verifying);
  const wasBusy = useRef(false);
  useEffect(() => {
    if (!busy) { if (wasBusy.current) onChanged(); wasBusy.current = false; return; }
    wasBusy.current = true;
    const t = setInterval(reload, 2500);
    return () => clearInterval(t);
  }, [busy, reload]); // eslint-disable-line react-hooks/exhaustive-deps
  const [show, setShow] = useState<ResultFilter>('all');
  useEffect(() => setShow('all'), [searchId]);
  // Rejected companies (sellers, job posts, wrong audience) are counted but never listed.
  const { all, rejected } = useMemo(() => {
    const seen = new Set<string>();
    const NEED = { yes: 0, maybe: 1, none: 2, no: 3 };
    const rank = (p: any) => NEED[needOf(p).level] * 10 + (isVerified(p) ? 0 : 1);
    const found: any[] = (data?.results ?? []).filter((r: any) => r.prospect && !seen.has(r.prospect.id) && seen.add(r.prospect.id)).map((r: any) => r.prospect);
    const kept = found.filter((p) => p.status !== 'REJECTED').sort((a, b) => rank(a) - rank(b));
    return { all: kept, rejected: found.length - kept.length };
  }, [data]);
  if (!data) return <RowsSkeleton />;
  const groups: Record<ResultFilter, any[]> = { all, verified: all.filter(isVerified), review: all.filter((p: any) => ['NEW', 'VERIFYING', 'NEEDS_VERIFICATION'].includes(p.status)) };
  const rows = groups[show];
  const unchecked = all.filter((p: any) => p.status === 'NEEDS_VERIFICATION' && !isChecked(p));
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2 text-[13px]">
        <Status tone={s.status === 'SUCCEEDED' ? 'success' : s.status === 'FAILED' || s.status === 'BLOCKED' ? 'error' : 'info'}>{running ? 'Searching' : verifying ? 'Verifying' : s.status === 'SUCCEEDED' ? 'Done' : s.status.toLowerCase()}</Status>
        <span className="text-muted-foreground">“{s.brief}” · {s.mode === 'REQUIREMENT' ? 'Requirement' : 'General'} · {s.resultCount} results · {timeAgo(s.createdAt)}</span>
        {all.length > 0 && !running && <div className="ml-auto"><Segmented size="xs" value={show} onChange={setShow} items={[
          { value: 'all', label: `All ${all.length}` },
          { value: 'verified', label: <><CheckCircle2 className="size-3.5 text-success" />Verified {groups.verified.length}</> },
          { value: 'review', label: <><CircleDashed className="size-3.5 text-warning" />To verify {groups.review.length}</> },
        ]} /></div>}
      </div>
      {s.error && <Notice tone={s.status === 'SUCCEEDED' ? 'info' : 'warning'}>{s.error}</Notice>}
      {s.queries?.length > 0 && <details className="text-[12px] text-muted-foreground"><summary className="w-fit cursor-pointer font-semibold hover:text-foreground">Queries sent ({s.queries.length})</summary><p className="mt-1.5">{s.queries.map((q: string) => <code key={q} className="mr-1.5 rounded bg-muted px-1 py-0.5">{q}</code>)}</p></details>}
      {!busy && pending.length > 0 && <Notice tone="warning">{`${pending.length} ${pending.length === 1 ? 'result was' : 'results were'} not checked because the check stopped with an error.`}</Notice>}
      {!busy && unchecked.length > 0 && <Notice tone="warning" title={`${unchecked.length} of ${all.length} companies were not checked`}>{`${String(unchecked[0].verification?.relevance?.note ?? 'The AI check could not run').replace(/\.$/, '')}.`} After this is fixed, open a company and choose Verify again.</Notice>}
      {!running && <LeadTotals rows={rows} />}
      {!busy && <FindFounders rows={rows} reload={reload} />}
      <div className="surface overflow-hidden">
        {running ? <RowsSkeleton rows={4} /> : <DataTable key={`${searchId}:${show}`} pageSize={PAGE_SIZE} rows={rows} columns={leadCols(onOpen)} onRowClick={(p) => onOpen(p.id)} empty={<Empty title={verifying ? 'Verifying results…' : all.length ? 'Nothing in this group' : rejected ? 'No matching companies in this search' : 'No prospects from this search'}>{all.length && !verifying ? 'Choose All to see every result.' : verifying ? 'Each result is checked against its source before it appears here.' : `${rejected ? `${rejected} ${rejected === 1 ? 'result was' : 'results were'} left out because they are sellers, job posts or not a match. ` : ''}Try a broader description, a different location, or a general search.`}</Empty>} />}
      </div>
    </div>
  );
}

function ProspectTable({ customerId, status, onOpen, empty }: { customerId: string; status: string; onOpen: (id: string) => void; empty: string }) {
  const { data, loading, reload } = useApi<any>(`/discovery/prospects${qs({ customerId, status })}`);
  return <div className="flex flex-col gap-3"><LeadTotals rows={data?.prospects ?? []} /><FindFounders rows={data?.prospects ?? []} reload={reload} /><div className="surface overflow-hidden">{loading && !data ? <RowsSkeleton /> : <DataTable key={status} pageSize={PAGE_SIZE} rows={data?.prospects ?? []} columns={leadCols(onOpen)} onRowClick={(p) => onOpen(p.id)} empty={<Empty title={empty} />} />}</div></div>;
}

function History({ searches, onPick }: { searches: any[]; onPick: (id: string) => void }) {
  const cols: Column<any>[] = [
    { key: 'brief', header: 'Search', cell: (s) => <span className="line-clamp-1 font-semibold">{s.brief}</span> },
    { key: 'mode', header: 'Mode', cell: (s) => <span className="text-muted-foreground">{s.mode === 'REQUIREMENT' ? 'Requirement' : 'General'}{s.scheduleId ? ' · scheduled' : ''}</span> },
    { key: 'res', header: 'Results', align: 'right', cell: (s) => <span className="tabular">{s.resultCount}</span> },
    { key: 'new', header: 'New prospects', align: 'right', cell: (s) => <span className="font-semibold tabular">{s.newProspects}</span> },
    { key: 'when', header: 'When', hideBelow: 'md', cell: (s) => <span className="text-muted-foreground">{fmtDate(s.createdAt, true)}</span> },
    { key: 'st', header: 'Status', cell: (s) => <Status tone={s.status === 'SUCCEEDED' ? 'success' : ['FAILED', 'BLOCKED'].includes(s.status) ? 'error' : 'info'}>{s.status.toLowerCase()}</Status> },
  ];
  return <div className="surface overflow-hidden"><DataTable pageSize={PAGE_SIZE} rows={searches} columns={cols} onRowClick={(s) => onPick(s.id)} empty={<Empty title="No searches yet" />} /></div>;
}

function Schedules({ customerId }: { customerId: string }) {
  const { data, reload } = useApi<any>(`/discovery/schedules?customerId=${customerId}`);
  const { user } = useSession();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ mode: 'REQUIREMENT', brief: '', cadence: 'WEEKLY', queriesPerRun: '2' });
  const toast = useToast();
  const create = async () => {
    try { await api.post('/discovery/schedules', { customerId, mode: f.mode, brief: f.brief, cadence: f.cadence, queriesPerRun: Number(f.queriesPerRun) }); setOpen(false); reload(); toast.success('Schedule created', 'It runs only after a Super Admin approves it.'); }
    catch (e: any) { toast.error('Not saved', e.message); }
  };
  const approve = async (id: string, enabled: boolean) => { try { await api.post(`/discovery/schedules/${id}/approve`, { enabled }); reload(); } catch (e: any) { toast.error('Not changed', e.message); } };
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><p className="text-[13px] text-muted-foreground">Automatic searches run on a schedule within the customer's monthly search limit, after Super Admin approval.</p><Button icon={<Plus className="size-4" />} onClick={() => setOpen(true)}>New schedule</Button></div>
      <div className="surface divide-y divide-border">
        {!data?.schedules?.length && <Empty icon={<CalendarClock className="size-4" />} title="No schedules" />}
        {data?.schedules?.map((s: any) => (
          <div key={s.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
            <div className="min-w-0 flex-1"><p className="truncate text-[13.5px] font-semibold">{s.brief}</p><p className="text-[12.5px] text-muted-foreground">{s.cadence === 'DAILY' ? 'Daily' : 'Weekly'} · {s.queriesPerRun} searches per run · {s.lastRunAt ? `last run ${timeAgo(s.lastRunAt)}` : 'not run yet'}</p></div>
            {s.enabled ? <Status tone="success">Running</Status> : s.approvedAt ? <Status>Paused</Status> : <Status tone="warning">Awaiting approval</Status>}
            {user?.role === 'SUPER_ADMIN' && <Button size="sm" variant={s.enabled ? 'secondary' : 'primary'} icon={<ShieldCheck className="size-4" />} onClick={() => approve(s.id, !s.enabled)}>{s.enabled ? 'Pause' : 'Approve and start'}</Button>}
          </div>
        ))}
      </div>
      <Modal open={open} onClose={() => setOpen(false)} title="New discovery schedule" footer={<><Button onClick={() => setOpen(false)}>Cancel</Button><Button variant="primary" disabled={f.brief.trim().length < 5} onClick={create}>Create</Button></>}>
        <div className="flex flex-col gap-3">
          <Segmented value={f.mode} onChange={(mode) => setF({ ...f, mode })} items={[{ value: 'REQUIREMENT', label: 'Requirement' }, { value: 'GENERAL', label: 'General' }]} />
          <Field label="What to look for"><Textarea rows={3} value={f.brief} onChange={(e) => setF({ ...f, brief: e.target.value })} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Cadence"><Select value={f.cadence} onChange={(e) => setF({ ...f, cadence: e.target.value })}><option value="WEEKLY">Weekly</option><option value="DAILY">Daily</option></Select></Field>
            <Field label="Searches per run"><Select value={f.queriesPerRun} onChange={(e) => setF({ ...f, queriesPerRun: e.target.value })}>{[1, 2, 3].map((n) => <option key={n}>{n}</option>)}</Select></Field>
          </div>
        </div>
      </Modal>
    </>
  );
}

function ProspectDrawer({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const { data, reload } = useApi<any>(`/discovery/prospects/${id}`);
  const p = data?.prospect;
  const [edit, setEdit] = useState<any>(null);
  const [score, setScore] = useState<ScoreKind>('confidence');
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  useEffect(() => { if (p) setEdit({ companyName: p.companyName ?? '', website: p.website ?? '', personName: p.personName ?? '', personTitle: p.personTitle ?? '', email: p.email ?? '', phone: p.phone ?? '', emailSourceUrl: p.emailSourceUrl ?? '' }); }, [p?.id, p?.updatedAt]); // eslint-disable-line
  const save = async (status?: string, rejectReason?: string) => {
    setBusy(true);
    try {
      const body: any = { companyName: edit.companyName || undefined, personName: edit.personName || null, personTitle: edit.personTitle || null, phone: edit.phone.trim() || null, ...(edit.website ? { website: edit.website } : {}) };
      if (edit.email && edit.email !== p.email) { body.email = edit.email; body.emailSourceUrl = edit.emailSourceUrl; }
      if (status) body.status = status;
      if (rejectReason) body.rejectReason = rejectReason;
      await api.patch(`/discovery/prospects/${id}`, body);
      toast.success(status === 'VERIFIED' ? 'Prospect verified' : status === 'REJECTED' ? 'Prospect rejected' : 'Saved');
      reload(); onChanged();
    } catch (e: any) { toast.error('Not saved', e.message); } finally { setBusy(false); }
  };
  const checks = p ? (Object.entries(p.verification ?? {}) as Array<[string, any]>).filter(([k]) => !['profile', 'people'].includes(k)) : [];
  const LABEL: Record<string, string> = { source: 'Source page', identity: 'Company identity', contact: 'Business contact', evidence: 'Evidence of requirement', relevance: 'Audience and service match', person: 'Reviewed by a person' };
  return (
    <Drawer open onClose={onClose} width={620} title={p?.companyName || p?.domain || 'Prospect'} subtitle={p && <span className="flex items-center gap-2"><Status tone={P_STATUS[p.status]?.tone}>{P_STATUS[p.status]?.label}</Status>{p.website && <a href={p.website} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 hover:text-foreground"><Globe className="size-3" />{p.domain}</a>}</span>}
      footer={p && !['CONVERTED', 'SUPPRESSED'].includes(p.status) && <>
        {p.status !== 'REJECTED' && <Button variant="ghost" onClick={() => save('REJECTED', 'Rejected by a person')} icon={<XCircle className="size-4" />}>Reject</Button>}
        <Button onClick={async () => { await api.post(`/discovery/prospects/${id}/reverify`); toast.info('Verification restarted'); }} icon={<RefreshCw className="size-4" />}>Verify again</Button>
        {p.status !== 'VERIFIED' && <Button variant="primary" loading={busy} onClick={() => save('VERIFIED')} icon={<CheckCircle2 className="size-4" />}>Mark verified</Button>}
      </>}>
      {!p ? <RowsSkeleton rows={4} /> : (
        <>
          {p.status === 'REJECTED' && (
            <DrawerSection title="Why it was rejected">
              <div className="flex gap-2.5 text-[13.5px]">
                <XCircle className="mt-0.5 size-4 shrink-0 text-error" />
                <div className="min-w-0">
                  <p className="font-semibold">{p.rejectReason || 'No reason was recorded'}</p>
                  {relevanceReasons(p).length > 0 && <ul className="mt-1.5 flex list-disc flex-col gap-1 pl-4 text-[13px] text-muted-foreground">{relevanceReasons(p).map((r) => <li key={r}>{r}</li>)}</ul>}
                </div>
              </div>
            </DrawerSection>
          )}
          <DrawerSection title="Lead summary"><LeadSummary p={p} /></DrawerSection>
          <DrawerSection title="Founders and decision makers"><People p={p} reload={reload} /></DrawerSection>
          <DrawerSection title="Scores">
            <div className="grid grid-cols-3 gap-3">
              {(Object.keys(SCORES) as ScoreKind[]).map((k) => (
                <button key={k} type="button" aria-pressed={score === k} onClick={() => setScore(k)} className={`rounded-md border p-3 text-left ${score === k ? 'border-primary' : 'border-border hover:bg-muted/60'}`}><p className="text-[12px] text-muted-foreground">{SCORES[k].label}</p><p className="text-[22px] font-bold tabular">{p[SCORES[k].field] ?? '—'}</p></button>
              ))}
            </div>
            <div className="mt-3 rounded-md border border-border p-3.5"><ScoreDetails p={p} kind={score} /></div>
          </DrawerSection>
          <DrawerSection title="Verification">
            <ul className="flex flex-col gap-2">
              {checks.map(([k, c]) => (
                <li key={k} className="flex gap-2.5 text-[13px]">
                  {c.ok === true ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" /> : c.ok === false ? <XCircle className="mt-0.5 size-4 shrink-0 text-error" /> : <Clock className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
                  <span><span className="font-semibold">{LABEL[k] ?? k}</span><span className="block text-muted-foreground">{c.note}</span></span>
                </li>
              ))}
            </ul>
          </DrawerSection>
          <DrawerSection title="Sources">
            <ul className="flex flex-col gap-2.5">
              {(p.evidence ?? []).map((e: any) => (
                <li key={e.url} className="rounded-md border border-border p-3 text-[13px]">
                  <a href={e.url} target="_blank" rel="noreferrer noopener" className="flex items-start gap-1.5 font-semibold hover:text-primary"><ExternalLink className="mt-0.5 size-3.5 shrink-0" /><span className="line-clamp-2">{e.title}</span></a>
                  <p className="mt-0.5 truncate text-[12px] text-muted-foreground">{e.url}</p>
                  {e.quote && <blockquote className="mt-2 border-l-2 border-primary/40 pl-2.5 text-[13px] italic text-foreground/80">“{e.quote}”</blockquote>}
                  {e.date && <p className="mt-1 text-[12px] text-muted-foreground">Dated {fmtDate(e.date)}</p>}
                </li>
              ))}
            </ul>
          </DrawerSection>
          {edit && (
            <DrawerSection title="Details">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Company"><Input value={edit.companyName} onChange={(e) => setEdit({ ...edit, companyName: e.target.value })} /></Field>
                <Field label="Website"><Input value={edit.website} onChange={(e) => setEdit({ ...edit, website: e.target.value })} placeholder="https://" /></Field>
                <Field label="Person"><Input value={edit.personName} onChange={(e) => setEdit({ ...edit, personName: e.target.value })} /></Field>
                <Field label="Title"><Input value={edit.personTitle} onChange={(e) => setEdit({ ...edit, personTitle: e.target.value })} /></Field>
                <Field label="Phone" hint="Only numbers published by the organisation"><Input value={edit.phone} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} /></Field>
                <Field label="Business email" hint={p.emailSourceUrl ? `Found on ${p.emailSourceUrl}` : 'Only addresses published by the organisation'}><Input value={edit.email} onChange={(e) => setEdit({ ...edit, email: e.target.value })} /></Field>
                <Field label="Where it is published" hint="Required when adding an email."><Input value={edit.emailSourceUrl} onChange={(e) => setEdit({ ...edit, emailSourceUrl: e.target.value })} placeholder="https://company.com/contact" /></Field>
              </div>
              <Button className="mt-3" size="sm" loading={busy} onClick={() => save()}>Save details</Button>
              {data.campaigns?.length > 0 && <div className="mt-4"><KeyValues items={data.campaigns.map((c: any) => ['Campaign', `${c.name} · ${c.recipientStatus.toLowerCase()}`])} /></div>}
            </DrawerSection>
          )}
        </>
      )}
    </Drawer>
  );
}
