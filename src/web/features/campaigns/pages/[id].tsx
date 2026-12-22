/**
 * Campaign builder (steps 2–5) and, once approved, the live campaign monitor.
 */
import { useEffect, useMemo, useState } from 'react';
import { useParams, useSearchParams, Link } from 'react-router-dom';
import { ArrowLeft, Check, Mail, Pause, Play, Square, Sparkles, ShieldCheck, AlertTriangle, Plus, Trash2 } from 'lucide-react';
import { AgencyPage } from '../../../shared/layout/AppShell';
import { useApi } from '../../../shared/lib/useApi';
import { api } from '../../../shared/lib/api';
import { Button, Checkbox, Empty, ErrorNote, Field, Input, Notice, Segmented, Select, Status, Textarea, Toggle, Meter, cx } from '../../../shared/ui/core';
import { DataTable, type Column } from '../../../shared/ui/table';
import { PageSkeleton } from '../../../shared/ui/skeleton';
import { useToast } from '../../../shared/ui/toast';
import { fmtDate, timeAgo, toLocalInput } from '../../../shared/lib/format';
import { CAMPAIGN_STATUS } from './index';

export default function CampaignPage() {
  return <AgencyPage title="Campaign"><Campaign /></AgencyPage>;
}

const STEPS = ['Customer', 'Prospects', 'Template', 'Review & schedule', 'Approve'];

function Campaign() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const { data, reload, error } = useApi<any>(`/campaigns/${id}`);
  const c = data?.campaign;
  const step = Number(params.get('step') || 0) || (c ? (c.status !== 'DRAFT' ? 6 : !data.recipients.length ? 2 : !(c.steps as any[]).length ? 3 : data.recipients.some((r: any) => !r.drafts.length) ? 4 : 5) : 2);
  const go = (n: number) => { const p = new URLSearchParams(params); p.set('step', String(n)); setParams(p); document.getElementById('main')?.scrollTo({ top: 0 }); };
  if (error) return <ErrorNote>{error}</ErrorNote>;
  if (!c) return <PageSkeleton />;
  if (c.status !== 'DRAFT') return <Monitor data={data} reload={reload} />;
  return (
    <>
      <Link to={`/campaigns?customer=${c.customerId}`} className="mb-3 inline-flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground hover:text-foreground"><ArrowLeft className="size-3.5" /> Email Campaigns</Link>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div><input defaultValue={c.name} onBlur={(e) => e.target.value !== c.name && api.put(`/campaigns/${c.id}`, { name: e.target.value }).then(reload)} className="t-title w-full min-w-[300px] rounded-md bg-transparent outline-none hover:bg-muted focus:bg-muted" aria-label="Campaign name" /><p className="text-[13px] text-muted-foreground">Draft · nothing is sent until step 5</p></div>
      </div>
      <ol className="mb-6 grid grid-cols-5 gap-1.5">
        {STEPS.map((s, i) => {
          const n = i + 1;
          return (
            <li key={s}>
              <button disabled={n === 1} onClick={() => go(n)} className={cx('flex w-full flex-col gap-1.5 text-left disabled:cursor-default')}>
                <span className={cx('h-1 rounded-full', n < step ? 'bg-primary/50' : n === step ? 'bg-primary' : 'bg-border')} />
                <span className={cx('text-[12.5px] font-semibold', n === step ? 'text-foreground' : 'text-muted-foreground')}><span className="tabular">{n}.</span> <span className="hidden sm:inline">{s}</span></span>
              </button>
            </li>
          );
        })}
      </ol>
      {step <= 2 && <ProspectsStep data={data} onDone={() => { reload(); go(3); }} />}
      {step === 3 && <TemplateStep data={data} onDone={() => { reload(); go(4); }} />}
      {step === 4 && <ReviewStep data={data} reload={reload} onDone={() => go(5)} />}
      {step === 5 && <ApproveStep data={data} reload={reload} />}
    </>
  );
}

function ProspectsStep({ data, onDone }: { data: any; onDone: () => void }) {
  const c = data.campaign;
  const { data: ps } = useApi<any>(`/discovery/prospects?customerId=${c.customerId}&status=VERIFIED,IN_CAMPAIGN`);
  const [sel, setSel] = useState<Set<string>>(new Set(data.recipients.map((r: any) => r.prospectId)));
  const [busy, setBusy] = useState(false);
  const [skipped, setSkipped] = useState<any[]>([]);
  const rows = (ps?.prospects ?? []).filter((p: any) => p.emailStatus === 'VALID');
  const cols: Column<any>[] = [
    { key: 'org', header: 'Prospect', cell: (p) => <span className="min-w-0"><span className="block truncate font-semibold">{p.companyName ?? p.domain}</span><span className="block truncate text-[12.5px] text-muted-foreground">{p.personName ?? '—'} · {p.email}</span></span> },
    { key: 'req', header: 'Requirement', hideBelow: 'lg', cell: (p) => <span className="line-clamp-1 max-w-[280px] text-[12.5px] text-muted-foreground">{p.requirement ?? '—'}</span> },
    { key: 'fit', header: 'Fit', cell: (p) => <Meter value={p.fitScore} /> },
    { key: 'intent', header: 'Intent', cell: (p) => <Meter value={p.intentScore} /> },
    { key: 'st', header: '', hideBelow: 'md', cell: (p) => p.status === 'IN_CAMPAIGN' ? <Status tone="info">In a campaign</Status> : null },
  ];
  const save = async () => {
    setBusy(true);
    try { const r = await api.put(`/campaigns/${c.id}/recipients`, { prospectIds: [...sel] }); setSkipped(r.skipped); if (!r.skipped.length) onDone(); } finally { setBusy(false); }
  };
  return (
    <div className="flex flex-col gap-4">
      <Notice>Only verified prospects with a checked business email are listed. Addresses that unsubscribed, bounced or are in another active campaign are skipped automatically.</Notice>
      {skipped.length > 0 && <Notice tone="warning" title={`${skipped.length} not added`} action={<Button size="sm" onClick={onDone}>Continue</Button>}>{skipped.map((s) => s.reason).join(' · ')}</Notice>}
      <div className="surface overflow-hidden">
        <DataTable rows={rows} columns={cols} selected={sel} onToggle={(pid) => setSel((s) => { const n = new Set(s); n.has(pid) ? n.delete(pid) : n.add(pid); return n; })} onToggleAll={(all) => setSel(all ? new Set(rows.map((r: any) => r.id)) : new Set())}
          empty={<Empty title="No verified prospects">Run a search in Lead Finder and verify prospects first.</Empty>} />
      </div>
      <div className="flex items-center justify-end gap-3"><span className="text-[13px] text-muted-foreground">{sel.size} selected</span><Button variant="primary" loading={busy} disabled={!sel.size} onClick={save}>Continue to template</Button></div>
    </div>
  );
}

function TemplateStep({ data, onDone }: { data: any; onDone: () => void }) {
  const c = data.campaign;
  const { data: t } = useApi<any>(`/templates?customerId=${c.customerId}`);
  const [steps, setSteps] = useState<any[]>(c.steps?.length ? c.steps : []);
  const [tplId, setTplId] = useState<string | null>(c.templateId);
  const [mode, setMode] = useState<'FIXED' | 'AI_PREPARED'>(c.personalization);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const pick = (tp: any) => { setTplId(tp.id); setSteps([{ delayDays: 0, subject: tp.subject, body: tp.body }, ...(tp.followUps ?? [])]); };
  const save = async () => {
    setBusy(true); setErr(null);
    try { await api.put(`/campaigns/${c.id}`, { templateId: tplId, steps, personalization: mode }); onDone(); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <div className="grid gap-5 lg:grid-cols-[280px_minmax(0,1fr)]">
      <aside className="surface self-start p-2">
        <p className="t-overline px-2 pb-1.5 pt-1 uppercase">Templates</p>
        {t?.templates?.map((tp: any) => (
          <button key={tp.id} onClick={() => pick(tp)} className={cx('flex w-full flex-col rounded-md px-2.5 py-2 text-left', tplId === tp.id ? 'bg-soft' : 'hover:bg-muted')}>
            <span className="text-[13px] font-semibold">{tp.name}</span>
            <span className="text-[12px] text-muted-foreground">{tp.customerId ? 'This customer' : tp.industry ?? 'Any industry'} · {1 + (tp.followUps?.length ?? 0)} emails</span>
          </button>
        ))}
      </aside>
      <div className="flex flex-col gap-4">
        {err && <ErrorNote>{err}</ErrorNote>}
        {!steps.length ? <div className="surface"><Empty icon={<Mail className="size-4" />} title="Choose a template">Pick one on the left. You can edit every email before review.</Empty></div> : (
          <>
            <div className="surface p-4">
              <p className="mb-2 text-[13px] font-semibold">Personalisation</p>
              <Segmented value={mode} onChange={setMode} items={[{ value: 'FIXED', label: 'Template with verified variables' }, { value: 'AI_PREPARED', label: 'Add an AI opening line' }]} />
              <p className="mt-2 text-[12.5px] text-muted-foreground">{mode === 'FIXED' ? 'Variables are filled only with verified prospect data. What you review is exactly what is sent.' : 'AI writes one opening sentence per prospect from verified facts, before approval. You review every email; nothing changes after approval.'}</p>
            </div>
            {steps.map((s, i) => (
              <section key={i} className="surface p-4">
                <div className="mb-3 flex items-center justify-between">
                  <p className="t-section">{i === 0 ? 'First email' : `Follow-up ${i}`}</p>
                  <div className="flex items-center gap-2">
                    {i > 0 && <label className="flex items-center gap-1.5 text-[12.5px] text-muted-foreground">after <Input type="number" min={1} max={60} value={s.delayDays} onChange={(e) => setSteps(steps.map((x, j) => (j === i ? { ...x, delayDays: Number(e.target.value) } : x)))} className="h-7 w-14 text-center" /> days without a reply</label>}
                    {i > 0 && <button aria-label="Remove follow-up" onClick={() => setSteps(steps.filter((_, j) => j !== i))} className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-error"><Trash2 className="size-3.5" /></button>}
                  </div>
                </div>
                <Field label="Subject"><Input value={s.subject} onChange={(e) => setSteps(steps.map((x, j) => (j === i ? { ...x, subject: e.target.value } : x)))} /></Field>
                <Field label="Message" className="mt-3"><Textarea rows={9} value={s.body} onChange={(e) => setSteps(steps.map((x, j) => (j === i ? { ...x, body: e.target.value } : x)))} className="font-[ui-monospace,monospace] text-[13px]" /></Field>
              </section>
            ))}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[12.5px] text-muted-foreground">Variables: {t?.variables?.map((v: string) => <code key={v} className="mr-1 rounded bg-muted px-1">{`{{${v}}}`}</code>)} · fallback: <code className="rounded bg-muted px-1">{'{{company|your team}}'}</code></p>
              <div className="flex gap-2">
                {steps.length < 4 && <Button icon={<Plus className="size-4" />} onClick={() => setSteps([...steps, { delayDays: 4, subject: `Re: ${steps[0].subject}`, body: 'Hi {{firstName|there}},\n\n\n\n{{senderName}}' }])}>Follow-up</Button>}
                <Button variant="primary" loading={busy} onClick={save}>Continue to review</Button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function ReviewStep({ data, reload, onDone }: { data: any; reload: () => void; onDone: () => void }) {
  const c = data.campaign;
  const [s, setS] = useState({ startAt: toLocalInput(c.startAt ?? new Date(Date.now() + 3600_000)), dailyLimit: c.dailyLimit, quietStartHour: c.quietStartHour, quietEndHour: c.quietEndHour, sendWeekends: c.sendWeekends, timezone: c.timezone });
  const [busy, setBusy] = useState(false);
  const [who, setWho] = useState<string | null>(data.recipients[0]?.id ?? null);
  const prepared = data.recipients.every((r: any) => r.drafts.length);
  const preparing = !prepared && c.personalization === 'AI_PREPARED' && busy;
  useEffect(() => { if (prepared || !busy) return; const t = setInterval(reload, 2000); return () => clearInterval(t); }, [prepared, busy, reload]);
  useEffect(() => { if (prepared) setBusy(false); }, [prepared]);
  const prepare = async () => {
    setBusy(true);
    await api.put(`/campaigns/${c.id}`, { startAt: new Date(s.startAt).toISOString(), dailyLimit: Number(s.dailyLimit), quietStartHour: Number(s.quietStartHour), quietEndHour: Number(s.quietEndHour), sendWeekends: s.sendWeekends, timezone: s.timezone });
    await api.post(`/campaigns/${c.id}/prepare`);
    reload();
    if (c.personalization !== 'AI_PREPARED') setBusy(false);
  };
  const r = data.recipients.find((x: any) => x.id === who);
  const hours = Array.from({ length: 24 }, (_, h) => h);
  return (
    <div className="grid gap-5 xl:grid-cols-[360px_minmax(0,1fr)]">
      <section className="surface flex flex-col gap-3.5 self-start p-4">
        <p className="t-section">Schedule and limits</p>
        <Field label="Start"><Input type="datetime-local" value={s.startAt} onChange={(e) => setS({ ...s, startAt: e.target.value })} /></Field>
        <Field label="Emails per day" hint="Rolling 24 hours, this campaign."><Input type="number" min={1} max={500} value={s.dailyLimit} onChange={(e) => setS({ ...s, dailyLimit: Number(e.target.value) })} /></Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Send from"><Select value={s.quietEndHour} onChange={(e) => setS({ ...s, quietEndHour: Number(e.target.value) })}>{hours.map((h) => <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>)}</Select></Field>
          <Field label="Until"><Select value={s.quietStartHour} onChange={(e) => setS({ ...s, quietStartHour: Number(e.target.value) })}>{hours.map((h) => <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>)}</Select></Field>
        </div>
        <label className="flex items-center gap-2.5 text-[13px]"><Toggle checked={s.sendWeekends} onChange={(sendWeekends) => setS({ ...s, sendWeekends })} label="Send at weekends" />Send at weekends</label>
        <Field label="Time zone"><Input value={s.timezone} onChange={(e) => setS({ ...s, timezone: e.target.value })} /></Field>
        <Button loading={busy} onClick={prepare} icon={c.personalization === 'AI_PREPARED' ? <Sparkles className="size-4" /> : undefined}>{prepared ? 'Save and prepare again' : 'Prepare emails for review'}</Button>
      </section>
      <section className="flex min-w-0 flex-col gap-3">
        {!prepared ? <div className="surface"><Empty title={preparing ? 'Preparing personalised emails…' : 'Prepare the emails to review them'}>Every email is shown exactly as it will be sent.</Empty></div> : (
          <>
            <div className="flex items-center gap-2"><span className="text-[13px] text-muted-foreground">Preview for</span><div className="w-[320px]"><Select value={who ?? ''} onChange={(e) => setWho(e.target.value)}>{data.recipients.map((x: any) => <option key={x.id} value={x.id}>{x.name ?? x.email} · {x.prospect?.companyName ?? ''}</option>)}</Select></div></div>
            {r?.drafts.map((d: any, i: number) => (
              <article key={i} className="surface overflow-hidden">
                <header className="border-b border-border bg-muted/40 px-4 py-2.5 text-[12.5px]">
                  <p><span className="text-muted-foreground">To</span> {r.email} <span className="ml-2 text-muted-foreground">From</span> {data.mailbox.smtp?.account ?? 'mailbox not connected'}</p>
                  <p className="mt-0.5 text-[14px] font-semibold">{d.subject}</p>
                  <p className="text-muted-foreground">{i === 0 ? 'Sent at the start' : `Sent ${(c.steps as any[])[i].delayDays} days later if there is no reply`}</p>
                </header>
                <pre className="whitespace-pre-wrap px-4 py-3.5 font-sans text-[14px] leading-relaxed">{d.body}</pre>
                <p className="border-t border-dashed border-border px-4 py-2 text-[12px] text-muted-foreground">An unsubscribe link and one-click unsubscribe header are added to every email.</p>
              </article>
            ))}
            <div className="flex justify-end"><Button variant="primary" onClick={onDone}>Continue to approval</Button></div>
          </>
        )}
      </section>
    </div>
  );
}

function ApproveStep({ data, reload }: { data: any; reload: () => void }) {
  const c = data.campaign;
  const [ok, setOk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const toast = useToast();
  const ready = data.recipients.length && data.recipients.every((r: any) => r.drafts.length);
  const approve = async () => {
    setBusy(true); setErr(null);
    try { await api.post(`/campaigns/${c.id}/approve`); toast.success('Campaign approved', 'Emails go out within the sending window, from the customer\'s mailbox.'); reload(); }
    catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  const items: Array<[string, React.ReactNode]> = [
    ['Sending mailbox', data.mailbox.smtp ? <>{data.mailbox.smtp.account} {data.mailbox.smtp.status === 'CONNECTED' ? <Status tone="success">Tested</Status> : <Status tone="error">Not working</Status>}</> : <Status tone="error">Not connected</Status>],
    ['Reply mailbox', data.mailbox.imap ? <>{data.mailbox.imap.account} <Status tone={data.mailbox.imap.status === 'CONNECTED' ? 'success' : 'error'}>{data.mailbox.imap.status.toLowerCase()}</Status></> : <span className="text-warning">Not connected: replies will not stop follow-ups automatically</span>],
    ['Prospects', `${data.recipients.length} verified`],
    ['Emails per prospect', `${(c.steps as any[]).length} (first email + ${(c.steps as any[]).length - 1} follow-ups)`],
    ['Starts', fmtDate(c.startAt, true)],
    ['Sending window', c.quietStartHour === c.quietEndHour ? 'Any time' : `${String(c.quietEndHour).padStart(2, '0')}:00–${String(c.quietStartHour).padStart(2, '0')}:00 ${c.timezone}${c.sendWeekends ? '' : ', weekdays only'}`],
    ['Daily limit', `${c.dailyLimit} emails`],
    ['Personalisation', c.personalization === 'FIXED' ? 'Template with verified variables' : 'AI opening line (prepared and frozen)'],
  ];
  return (
    <div className="mx-auto flex max-w-[720px] flex-col gap-4">
      {err && <ErrorNote>{err}</ErrorNote>}
      <section className="surface">
        <header className="border-b border-border px-5 py-4"><p className="t-section">Approve and schedule</p><p className="text-[13px] text-muted-foreground">After approval the emails are frozen. Replies stop follow-ups; unsubscribes and bounces are suppressed automatically.</p></header>
        <dl className="divide-y divide-border">{items.map(([k, v]) => <div key={k} className="flex flex-wrap gap-2 px-5 py-2.5 text-[13.5px]"><dt className="w-48 text-muted-foreground">{k}</dt><dd className="flex items-center gap-2">{v}</dd></div>)}</dl>
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-5 py-4">
          <Checkbox checked={ok} onChange={setOk} label="I reviewed the emails and approve sending them" />
          <Button variant="primary" loading={busy} disabled={!ok || !ready} onClick={approve} icon={<ShieldCheck className="size-4" />}>Approve campaign</Button>
        </footer>
      </section>
    </div>
  );
}

function Monitor({ data, reload }: { data: any; reload: () => void }) {
  const c = data.campaign;
  const toast = useToast();
  useEffect(() => { if (c.status !== 'RUNNING') return; const t = setInterval(reload, 15000); return () => clearInterval(t); }, [c.status, reload]);
  const act = async (a: string) => { try { await api.post(`/campaigns/${c.id}/${a}`); reload(); toast.success(a === 'pause' ? 'Campaign paused' : a === 'resume' ? 'Campaign resumed' : 'Campaign stopped'); } catch (e: any) { toast.error('Not changed', e.message); } };
  const counts = useMemo(() => {
    const by = (s: string) => data.recipients.filter((r: any) => r.status === s).length;
    const sent = data.messages.filter((m: any) => m.direction === 'OUT' && m.status === 'SENT').length;
    return [['Prospects', data.recipients.length], ['Emails sent', sent], ['Replied', by('REPLIED')], ['Bounced', by('BOUNCED')], ['Unsubscribed', by('UNSUBSCRIBED')], ['Uncertain', data.messages.filter((m: any) => m.status === 'UNCERTAIN').length]] as Array<[string, number]>;
  }, [data]);
  const R: Record<string, any> = { ACTIVE: ['In sequence', 'info'], PENDING: ['Pending', 'neutral'], REPLIED: ['Replied', 'success'], BOUNCED: ['Bounced', 'error'], UNSUBSCRIBED: ['Unsubscribed', 'neutral'], COMPLETED: ['Sequence finished', 'neutral'], STOPPED: ['Stopped', 'neutral'], SKIPPED: ['Skipped', 'neutral'] };
  const cols: Column<any>[] = [
    { key: 'who', header: 'Prospect', cell: (r) => <span className="min-w-0"><span className="block truncate font-semibold">{r.prospect?.companyName ?? r.email}</span><span className="block truncate text-[12.5px] text-muted-foreground">{r.name ?? ''} {r.email}</span></span> },
    { key: 'step', header: 'Progress', cell: (r) => <span className="tabular text-muted-foreground">{Math.min(r.nextStep, (c.steps as any[]).length)} of {(c.steps as any[]).length} sent</span> },
    { key: 'next', header: 'Next email', hideBelow: 'md', cell: (r) => <span className="text-muted-foreground">{r.status === 'ACTIVE' && r.nextSendAt ? fmtDate(r.nextSendAt, true) : '—'}</span> },
    { key: 'st', header: 'Status', cell: (r) => <Status tone={R[r.status]?.[1]}>{R[r.status]?.[0] ?? r.status}</Status> },
  ];
  return (
    <>
      <Link to={`/campaigns?customer=${c.customerId}`} className="mb-3 inline-flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground hover:text-foreground"><ArrowLeft className="size-3.5" /> Email Campaigns</Link>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div><div className="flex items-center gap-2"><h1 className="t-title">{c.name}</h1><Status tone={CAMPAIGN_STATUS[c.status].tone}>{CAMPAIGN_STATUS[c.status].label}</Status></div><p className="text-[13px] text-muted-foreground">Approved {fmtDate(c.approvedAt, true)} · from {data.mailbox.smtp?.account}</p></div>
        <div className="flex gap-2">
          {c.status === 'RUNNING' && <Button icon={<Pause className="size-4" />} onClick={() => act('pause')}>Pause</Button>}
          {c.status === 'PAUSED' && <Button variant="primary" icon={<Play className="size-4" />} onClick={() => act('resume')}>Resume</Button>}
          {['RUNNING', 'PAUSED'].includes(c.status) && <Button variant="danger" icon={<Square className="size-4" />} onClick={() => act('stop')}>Stop</Button>}
        </div>
      </div>
      {!data.approvalCurrent && c.status !== 'STOPPED' && <div className="mb-4"><Notice tone="error" title="Approved content changed">Sending is blocked because the stored emails no longer match what was approved.</Notice></div>}
      <section className="surface mb-5 grid grid-cols-3 sm:grid-cols-6">
        {counts.map(([l, v], i) => <div key={l} className={cx('px-4 py-3', i > 0 && 'border-l border-border', i >= 3 && 'max-sm:border-t')}><p className="text-[12px] text-muted-foreground">{l}</p><p className="text-[22px] font-bold tabular">{v}</p></div>)}
      </section>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_400px]">
        <div className="surface overflow-hidden"><DataTable rows={data.recipients} columns={cols} /></div>
        <section className="surface self-start">
          <p className="border-b border-border px-4 py-3 t-section">Delivery history</p>
          <ol className="max-h-[520px] overflow-y-auto scrollbar-thin">
            {!data.messages.length && <li className="px-4 py-5 text-[13px] text-muted-foreground">Nothing sent yet. The first emails go out at the start time, inside the sending window.</li>}
            {data.messages.map((m: any) => (
              <li key={m.id} className="border-b border-border px-4 py-2.5 text-[13px] last:border-b-0">
                <div className="flex items-center justify-between gap-2"><span className="truncate font-medium">{m.direction === 'IN' ? `Reply from ${m.fromAddr}` : m.toAddr}</span>
                  {m.status === 'SENT' ? <Status tone="success">Accepted</Status> : m.status === 'RECEIVED' ? <Status tone="primary">Reply</Status> : m.status === 'UNCERTAIN' ? <Status tone="warning">Unconfirmed</Status> : m.status === 'BOUNCED' ? <Status tone="error">Bounced</Status> : <Status>{m.status.toLowerCase()}</Status>}</div>
                <p className="truncate text-muted-foreground">{m.subject}</p>
                <p className="text-[12px] text-muted-foreground">{timeAgo(m.sentAt ?? m.receivedAt ?? m.createdAt)}{m.status === 'SENT' && m.providerResponse ? ` · ${m.providerResponse.slice(0, 40)}` : ''}{m.error ? <span className="text-error"> · {m.error}</span> : ''}</p>
              </li>
            ))}
          </ol>
          <p className="flex items-start gap-1.5 border-t border-border px-4 py-2.5 text-[12px] text-muted-foreground"><AlertTriangle className="mt-0.5 size-3 shrink-0" />“Accepted” means the mail server accepted the message. Delivery to the inbox is not something any server can confirm.</p>
        </section>
      </div>
      <p className="mt-3 flex items-center gap-1 text-[12px] text-muted-foreground"><Check className="size-3" />Follow-ups stop automatically when a prospect replies.</p>
    </>
  );
}
