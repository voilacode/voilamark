/**
 * Lead Finder: describe the audience, run a permitted search, review verified prospects in a
 * compact table. Every prospect links back to its public sources.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Radar, Search, ExternalLink, CheckCircle2, XCircle, CircleDashed, Clock, RefreshCw, ShieldCheck, Plus, CalendarClock, Globe } from 'lucide-react';
import { AgencyPage, ChooseCustomer } from '../../../shared/layout/AppShell';
import { useScope } from '../../../shared/layout/scope';
import { PageHeader } from '../../../shared/layout/PageHeader';
import { useApi } from '../../../shared/lib/useApi';
import { api, qs } from '../../../shared/lib/api';
import { useSession } from '../../../shared/lib/session';
import { Button, Empty, ErrorNote, Field, Input, Meter, Notice, Segmented, Status, Tabs, TagInput, Textarea, Select } from '../../../shared/ui/core';
import { Drawer, DrawerSection, KeyValues, Modal } from '../../../shared/ui/overlay';
import { DataTable, type Column } from '../../../shared/ui/table';
import { RowsSkeleton } from '../../../shared/ui/skeleton';
import { useToast } from '../../../shared/ui/toast';
import { fmtDate, timeAgo } from '../../../shared/lib/format';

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
  const [searchId, setSearchId] = useState<string | null>(params.get('search'));
  const [open, setOpen] = useState<string | null>(null);
  const { data: searches, reload: reloadSearches } = useApi<any>(customerId ? `/discovery/searches?customerId=${customerId}` : null);
  const latest = searchId ?? searches?.searches?.[0]?.id ?? null;
  const { data: counts, reload: reloadCounts } = useApi<any>(customerId ? `/discovery/prospects?customerId=${customerId}&status=NEEDS_VERIFICATION,VERIFIED` : null);
  const queue = counts?.prospects?.filter((p: any) => p.status === 'NEEDS_VERIFICATION').length ?? 0;
  const verified = counts?.prospects?.filter((p: any) => p.status === 'VERIFIED').length ?? 0;

  if (!customerId) return <><PageHeader title="Lead Finder" description="Discover businesses that match a customer's audience or are asking for its services." />{!loading && <ChooseCustomer purpose="Searches use the chosen customer's audience, services and exclusions." />}</>;

  return (
    <>
      <PageHeader title="Lead Finder" description={`${customer?.name} · public, permitted sources only. Raw results are verified before they become prospects.`} />
      <Composer customerId={customerId} onStarted={(id) => { setSearchId(id); setTab('results'); reloadSearches(); }} />
      <Tabs value={tab} onChange={setTab} className="mb-4 mt-6" items={[
        { value: 'results', label: 'Results' }, { value: 'queue', label: 'Verification queue', count: queue }, { value: 'verified', label: 'Verified prospects', count: verified },
        { value: 'history', label: 'Searches' }, { value: 'schedules', label: 'Schedules' },
      ]} />
      {tab === 'results' && (latest ? <Results searchId={latest} onOpen={setOpen} onChanged={reloadCounts} /> : <div className="surface"><Empty icon={<Radar className="size-4" />} title="No searches yet">Describe who you want to find above. Results come with their sources, and nothing is treated as a lead until it is verified.</Empty></div>)}
      {tab === 'queue' && <ProspectTable customerId={customerId} status="NEEDS_VERIFICATION" onOpen={setOpen} empty="Nothing waits for verification." />}
      {tab === 'verified' && <ProspectTable customerId={customerId} status="VERIFIED,IN_CAMPAIGN,REPLIED,INTERESTED,CONVERTED" onOpen={setOpen} empty="Verified prospects with checked business emails appear here." />}
      {tab === 'history' && <History searches={searches?.searches ?? []} onPick={(id) => { setSearchId(id); setTab('results'); }} />}
      {tab === 'schedules' && <Schedules customerId={customerId} />}
      {open && <ProspectDrawer id={open} onClose={() => setOpen(null)} onChanged={() => { reloadCounts(); }} />}
    </>
  );
}

function Composer({ customerId, onStarted }: { customerId: string; onStarted: (id: string) => void }) {
  const [mode, setMode] = useState<'GENERAL' | 'REQUIREMENT'>('REQUIREMENT');
  const [brief, setBrief] = useState('');
  const [f, setF] = useState({ industry: '', location: '', businessType: '', requirement: '', freshnessDays: '90', exclusions: [] as string[], maxQueries: '3' });
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const { data: providers } = useApi<any>('/discovery/providers');
  const serper = providers?.providers?.find((p: any) => p.id === 'serper');
  const go = async () => {
    setBusy(true); setErr(null);
    try {
      const filters: any = { exclusions: f.exclusions, maxQueries: Number(f.maxQueries) };
      for (const k of ['industry', 'location', 'businessType', 'requirement'] as const) if (f[k].trim()) filters[k] = f[k].trim();
      if (mode === 'REQUIREMENT') filters.freshnessDays = Number(f.freshnessDays);
      const r = await api.post('/discovery/searches', { customerId, mode, brief, filters });
      onStarted(r.search.id);
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <section className="surface p-4">
      {serper && !serper.approved && <div className="mb-3"><Notice tone="warning" title="Serper is not approved yet">A Super Admin enables it with a monthly budget in Settings → Integrations &amp; AI. Searches are blocked until then.</Notice></div>}
      {err && <div className="mb-3"><ErrorNote>{err}</ErrorNote></div>}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start">
        <div className="shrink-0"><Segmented value={mode} onChange={setMode} items={[{ value: 'REQUIREMENT', label: 'Requirement search', title: 'Businesses actively asking for these services' }, { value: 'GENERAL', label: 'General search', title: 'Businesses matching the audience' }]} /></div>
        <Textarea rows={2} value={brief} onChange={(e) => setBrief(e.target.value)} className="min-h-[38px] flex-1" placeholder={mode === 'REQUIREMENT' ? 'Find hospitals and clinic administrators in Hyderabad that may require practice management software.' : 'Find mid-sized manufacturing companies in Pune with 50–500 employees.'} />
        <Button variant="primary" className="h-[38px]" loading={busy} disabled={brief.trim().length < 5} onClick={go} icon={<Search className="size-4" />}>Find prospects</Button>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button onClick={() => setMore(!more)} className="text-[12.5px] font-semibold text-primary hover:underline">{more ? 'Hide filters' : 'Filters: industry, location, freshness, exclusions'}</button>
        <span className="text-[12.5px] text-muted-foreground">· up to {f.maxQueries} searches, each counted against the customer's monthly allowance</span>
      </div>
      {more && (
        <div className="mt-3 grid gap-3 border-t border-border pt-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Industry"><Input value={f.industry} onChange={(e) => setF({ ...f, industry: e.target.value })} placeholder="Healthcare" /></Field>
          <Field label="Location"><Input value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} placeholder="Hyderabad" /></Field>
          <Field label="Business type"><Input value={f.businessType} onChange={(e) => setF({ ...f, businessType: e.target.value })} placeholder="Multispeciality clinics" /></Field>
          <Field label="Service requirement"><Input value={f.requirement} onChange={(e) => setF({ ...f, requirement: e.target.value })} placeholder="Practice management software" /></Field>
          {mode === 'REQUIREMENT' && <Field label="Freshness"><Select value={f.freshnessDays} onChange={(e) => setF({ ...f, freshnessDays: e.target.value })}><option value="7">Past week</option><option value="31">Past month</option><option value="90">Past 3 months</option><option value="365">Past year</option></Select></Field>}
          <Field label="Searches"><Select value={f.maxQueries} onChange={(e) => setF({ ...f, maxQueries: e.target.value })}>{[1, 2, 3, 4, 5].map((n) => <option key={n}>{n}</option>)}</Select></Field>
          <Field label="Exclude" className="sm:col-span-2"><TagInput value={f.exclusions} onChange={(exclusions) => setF({ ...f, exclusions })} placeholder="Competitor names, domains or words" /></Field>
        </div>
      )}
    </section>
  );
}

function scoreCols(onOpen: (id: string) => void): Column<any>[] {
  return [
    { key: 'org', header: 'Organisation', cell: (p) => (
      <button onClick={(e) => { e.stopPropagation(); onOpen(p.id); }} className="flex min-w-0 items-center gap-2.5 text-left">
        <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-muted text-[11px] font-bold uppercase text-muted-foreground">{(p.companyName || p.domain || '?').slice(0, 2)}</span>
        <span className="min-w-0"><span className="block max-w-[260px] truncate font-semibold">{p.companyName || p.domain || 'Unidentified'}</span><span className="block max-w-[260px] truncate text-[12px] text-muted-foreground">{p.personName ? `${p.personName}${p.personTitle ? `, ${p.personTitle}` : ''}` : p.domain ?? 'No website'}</span></span>
      </button>
    ) },
    { key: 'req', header: 'Requirement', hideBelow: 'lg', cell: (p) => <span className="line-clamp-2 max-w-[320px] text-[12.5px] text-muted-foreground">{p.requirement || '—'}</span> },
    { key: 'contact', header: 'Contact', hideBelow: 'md', cell: (p) => p.email ? <span className="flex items-center gap-1.5 text-[12.5px]">{p.emailStatus === 'VALID' ? <CheckCircle2 className="size-3.5 text-success" /> : <CircleDashed className="size-3.5 text-warning" />}<span className="max-w-[180px] truncate">{p.email}</span></span> : <span className="text-[12.5px] text-muted-foreground">Not found</span> },
    { key: 'fit', header: 'Fit', cell: (p) => <Meter value={p.fitScore} label="Profile fit" /> },
    { key: 'intent', header: 'Intent', cell: (p) => <Meter value={p.intentScore} label="Buying intent" /> },
    { key: 'conf', header: 'Confidence', hideBelow: 'md', cell: (p) => <Meter value={p.confidenceScore} label="Verification confidence" /> },
    { key: 'status', header: 'Status', cell: (p) => <Status tone={P_STATUS[p.status]?.tone}>{P_STATUS[p.status]?.label ?? p.status}</Status> },
  ];
}

function Results({ searchId, onOpen, onChanged }: { searchId: string; onOpen: (id: string) => void; onChanged: () => void }) {
  const { data, reload } = useApi<any>(`/discovery/searches/${searchId}`);
  const s = data?.search;
  const running = s && ['QUEUED', 'RUNNING'].includes(s.status);
  const verifying = data?.results?.some((r: any) => !r.prospectId);
  const busy = !!(running || verifying);
  const wasBusy = useRef(false);
  useEffect(() => {
    if (!busy) { if (wasBusy.current) onChanged(); wasBusy.current = false; return; }
    wasBusy.current = true;
    const t = setInterval(reload, 2500);
    return () => clearInterval(t);
  }, [busy, reload]); // eslint-disable-line react-hooks/exhaustive-deps
  const [showRejected, setShowRejected] = useState(false);
  const rows = useMemo(() => {
    const seen = new Set<string>();
    return (data?.results ?? []).filter((r: any) => r.prospect && !seen.has(r.prospect.id) && seen.add(r.prospect.id)).map((r: any) => r.prospect).filter((p: any) => showRejected || p.status !== 'REJECTED');
  }, [data, showRejected]);
  if (!data) return <RowsSkeleton />;
  const rejected = new Set((data.results ?? []).filter((r: any) => r.prospect?.status === 'REJECTED').map((r: any) => r.prospect.id)).size;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2 text-[13px]">
        <Status tone={s.status === 'SUCCEEDED' ? 'success' : s.status === 'FAILED' || s.status === 'BLOCKED' ? 'error' : 'info'}>{running ? 'Searching' : verifying ? 'Verifying' : s.status === 'SUCCEEDED' ? 'Done' : s.status.toLowerCase()}</Status>
        <span className="text-muted-foreground">“{s.brief}” · {s.mode === 'REQUIREMENT' ? 'Requirement' : 'General'} · {s.resultCount} results · {timeAgo(s.createdAt)}</span>
        {rejected > 0 && <button onClick={() => setShowRejected(!showRejected)} className="ml-auto text-[12.5px] font-semibold text-muted-foreground hover:text-foreground">{showRejected ? 'Hide' : 'Show'} {rejected} rejected (sellers, jobs, off-target)</button>}
      </div>
      {s.error && <Notice tone={s.status === 'SUCCEEDED' ? 'info' : 'warning'}>{s.error}</Notice>}
      {s.queries?.length > 0 && <p className="text-[12px] text-muted-foreground">Queries sent: {s.queries.map((q: string) => <code key={q} className="mr-1.5 rounded bg-muted px-1 py-0.5">{q}</code>)}</p>}
      <div className="surface overflow-hidden">
        {running ? <RowsSkeleton rows={4} /> : <DataTable rows={rows} columns={scoreCols(onOpen)} onRowClick={(p) => onOpen(p.id)} empty={<Empty title={verifying ? 'Verifying results…' : 'No prospects from this search'}>{verifying ? 'Each result is checked against its source before it appears here.' : 'Try a broader description, a different location, or a general search.'}</Empty>} />}
      </div>
    </div>
  );
}

function ProspectTable({ customerId, status, onOpen, empty }: { customerId: string; status: string; onOpen: (id: string) => void; empty: string }) {
  const { data, loading } = useApi<any>(`/discovery/prospects${qs({ customerId, status })}`);
  return <div className="surface overflow-hidden">{loading && !data ? <RowsSkeleton /> : <DataTable rows={data?.prospects ?? []} columns={scoreCols(onOpen)} onRowClick={(p) => onOpen(p.id)} empty={<Empty title={empty} />} />}</div>;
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
  return <div className="surface overflow-hidden"><DataTable rows={searches} columns={cols} onRowClick={(s) => onPick(s.id)} empty={<Empty title="No searches yet" />} /></div>;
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
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  useEffect(() => { if (p) setEdit({ companyName: p.companyName ?? '', website: p.website ?? '', personName: p.personName ?? '', personTitle: p.personTitle ?? '', email: p.email ?? '', emailSourceUrl: p.emailSourceUrl ?? '' }); }, [p?.id, p?.updatedAt]); // eslint-disable-line
  const save = async (status?: string, rejectReason?: string) => {
    setBusy(true);
    try {
      const body: any = { companyName: edit.companyName || undefined, personName: edit.personName || null, personTitle: edit.personTitle || null, ...(edit.website ? { website: edit.website } : {}) };
      if (edit.email && edit.email !== p.email) { body.email = edit.email; body.emailSourceUrl = edit.emailSourceUrl; }
      if (status) body.status = status;
      if (rejectReason) body.rejectReason = rejectReason;
      await api.patch(`/discovery/prospects/${id}`, body);
      toast.success(status === 'VERIFIED' ? 'Prospect verified' : status === 'REJECTED' ? 'Prospect rejected' : 'Saved');
      reload(); onChanged();
    } catch (e: any) { toast.error('Not saved', e.message); } finally { setBusy(false); }
  };
  const checks = p ? Object.entries(p.verification ?? {}) as Array<[string, any]> : [];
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
          <DrawerSection title="Scores">
            <div className="grid grid-cols-3 gap-3">
              {([['Profile fit', p.fitScore, 'How well the organisation matches the target audience'], ['Buying intent', p.intentScore, 'Evidence they need these services now'], ['Confidence', p.confidenceScore, 'How well the facts were verified']] as const).map(([l, v, h]) => (
                <div key={l} className="rounded-md border border-border p-3" title={h}><p className="text-[12px] text-muted-foreground">{l}</p><p className="text-[22px] font-bold tabular">{v ?? '—'}</p></div>
              ))}
            </div>
          </DrawerSection>
          {p.requirement && <DrawerSection title="Requirement"><p className="text-[14px] leading-relaxed">{p.requirement}</p></DrawerSection>}
          <DrawerSection title="Verification">
            <ul className="flex flex-col gap-2">
              {checks.map(([k, c]) => (
                <li key={k} className="flex gap-2.5 text-[13px]">
                  {c.ok === true ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" /> : c.ok === false ? <XCircle className="mt-0.5 size-4 shrink-0 text-error" /> : <Clock className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
                  <span><span className="font-semibold">{LABEL[k] ?? k}</span><span className="block text-muted-foreground">{c.note}</span></span>
                </li>
              ))}
              {p.rejectReason && <li className="text-[13px] text-muted-foreground">Rejected: {p.rejectReason}</li>}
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
