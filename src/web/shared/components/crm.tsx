/**
 * CRM building blocks shared by the agency CRM and the customer portal:
 * the leads table, the pipeline board, and the lead drawer.
 */
import { useEffect, useMemo, useState, type DragEvent } from 'react';
import { Link } from 'react-router-dom';
import { Mail, Phone, StickyNote, CalendarPlus, ListTodo, Trophy, XCircle, CheckCircle2, Circle, Download, FileInput, Send, ExternalLink, Sparkles, Trash2, Plus } from 'lucide-react';
import { useApi } from '../lib/useApi';
import { api, qs } from '../lib/api';
import { useSession } from '../lib/session';
import { Avatar, Button, Checkbox, Empty, Field, Input, Select, Status, Textarea, Segmented, cx } from '../ui/core';
import { Drawer, DrawerSection, KeyValues, Modal } from '../ui/overlay';
import { DataTable, type Column } from '../ui/table';
import { RowsSkeleton } from '../ui/skeleton';
import { useToast } from '../ui/toast';
import { fmtDate, fmtMoney, timeAgo, toLocalInput } from '../lib/format';

export const STAGES = ['NEW_ENQUIRY', 'QUALIFIED', 'MEETING', 'PROPOSAL', 'NEGOTIATION', 'WON', 'LOST'] as const;
export const STAGE_UI: Record<string, { label: string; tone: any; dot: string }> = {
  NEW_ENQUIRY: { label: 'New enquiry', tone: 'info', dot: 'bg-primary' }, QUALIFIED: { label: 'Qualified', tone: 'primary', dot: 'bg-[#2F7FC1]' }, MEETING: { label: 'Meeting', tone: 'warning', dot: 'bg-warning' },
  PROPOSAL: { label: 'Proposal', tone: 'warning', dot: 'bg-[#8A4FB8]' }, NEGOTIATION: { label: 'Negotiation', tone: 'warning', dot: 'bg-[#C2546A]' }, WON: { label: 'Won', tone: 'success', dot: 'bg-success' }, LOST: { label: 'Lost', tone: 'neutral', dot: 'bg-muted-foreground' },
};
const SOURCE: Record<string, string> = { INBOUND_FORM: 'Enquiry form', OUTBOUND_EMAIL: 'Outreach reply', MANUAL: 'Added manually' };

export function LeadsTable({ customerId, view, onOpen, showCustomer }: { customerId: string | null; view?: 'enquiries' | 'qualified' | 'all'; onOpen: (id: string) => void; showCustomer?: boolean }) {
  const [q, setQ] = useState('');
  const stage = view === 'qualified' ? 'QUALIFIED,MEETING,PROPOSAL,NEGOTIATION' : undefined;
  const { data, loading } = useApi<any>(`/leads${qs({ customerId, view: view === 'enquiries' ? 'enquiries' : undefined, stage, q })}`, { pollMs: 30_000 });
  const cols: Column<any>[] = [
    { key: 'name', header: 'Name', cell: (l) => <span className="flex items-center gap-2.5"><Avatar name={l.name} size={28} /><span className="min-w-0"><span className="block truncate font-semibold">{l.name}</span><span className="block truncate text-[12.5px] text-muted-foreground">{l.company ?? '—'}</span></span></span> },
    ...(showCustomer ? [{ key: 'cust', header: 'Customer', hideBelow: 'xl' as const, cell: (l: any) => <span className="text-muted-foreground">{l.customerName}</span> }] : []),
    { key: 'contact', header: 'Contact', hideBelow: 'lg', cell: (l) => <span className="text-[12.5px]"><span className="block max-w-[200px] truncate">{l.email ?? '—'}</span><span className="block text-muted-foreground">{l.phone ?? ''}</span></span> },
    { key: 'source', header: 'Source', hideBelow: 'md', cell: (l) => <span className="text-[12.5px] text-muted-foreground">{SOURCE[l.source]}{l.campaign ? <span className="block truncate">{l.campaign}</span> : null}</span> },
    { key: 'req', header: 'Requirement', hideBelow: 'lg', cell: (l) => <span className="line-clamp-2 max-w-[280px] text-[12.5px] text-muted-foreground">{l.aiSummary?.replace(/^Test mode: /, '') ?? l.requirement ?? '—'}</span> },
    { key: 'stage', header: 'Status', cell: (l) => <Status tone={STAGE_UI[l.stage].tone}>{STAGE_UI[l.stage].label}</Status> },
    { key: 'last', header: 'Last contact', hideBelow: 'xl', cell: (l) => <span className="text-[12.5px] text-muted-foreground">{l.lastContactAt ? timeAgo(l.lastContactAt) : '—'}</span> },
    { key: 'owner', header: 'Assigned', hideBelow: 'xl', cell: (l) => l.assignedTo ? <span className="flex items-center gap-1.5 text-[12.5px]"><Avatar name={l.assignedTo.name} size={20} />{l.assignedTo.name.split(' ')[0]}</span> : <span className="text-muted-foreground">—</span> },
    { key: 'next', header: 'Next follow-up', hideBelow: 'md', cell: (l) => l.nextFollowUpAt ? <span className={cx('text-[12.5px] tabular', new Date(l.nextFollowUpAt) < new Date() ? 'font-semibold text-error' : 'text-muted-foreground')}>{fmtDate(l.nextFollowUpAt, true)}</span> : <span className="text-muted-foreground">—</span> },
  ];
  return (
    <div className="surface overflow-hidden">
      <div className="border-b border-border px-3 py-2.5"><div className="max-w-[300px]"><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search leads" className="h-8" /></div></div>
      {loading && !data ? <RowsSkeleton /> : <DataTable rows={data?.leads ?? []} columns={cols} onRowClick={(l) => onOpen(l.id)} empty={<Empty icon={<FileInput className="size-4" />} title={view === 'enquiries' ? 'No new enquiries' : 'No leads yet'}>{view === 'enquiries' ? 'Branded enquiry forms send submissions here instantly.' : 'Enquiries and interested outreach replies appear here.'}</Empty>} />}
    </div>
  );
}

export function PipelineBoard({ customerId, onOpen, showCustomer }: { customerId: string | null; onOpen: (id: string) => void; showCustomer?: boolean }) {
  const { data, reload, setData } = useApi<any>(`/leads/pipeline${qs({ customerId })}`, { pollMs: 45_000 });
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [qualify, setQualify] = useState<{ lead: any; stage: string } | null>(null);
  const [lose, setLose] = useState<any>(null);
  const toast = useToast();
  const move = async (lead: any, stage: string, extra: any = {}) => {
    if (lead.stage === stage) return;
    if (!lead.qualifiedAt && !['NEW_ENQUIRY', 'LOST'].includes(stage) && !extra.requirementConfirmed) return setQualify({ lead, stage });
    if (stage === 'LOST' && !extra.lostReason) return setLose(lead);
    setData((d: any) => d && ({ ...d, stages: d.stages.map((s: any) => ({ ...s, leads: s.stage === stage ? [{ ...lead, stage }, ...s.leads.filter((x: any) => x.id !== lead.id)] : s.leads.filter((x: any) => x.id !== lead.id) })) }));
    try { await api.post(`/leads/${lead.id}/stage`, { stage, ...extra }); } catch (e: any) { toast.error('Not moved', e.message); }
    reload();
  };
  const onDrop = (e: DragEvent, stage: string) => {
    e.preventDefault(); setOver(null);
    const lead = data?.stages.flatMap((s: any) => s.leads).find((l: any) => l.id === drag);
    if (lead) move(lead, stage);
  };
  if (!data) return <RowsSkeleton />;
  return (
    <>
      <div className="flex gap-3 overflow-x-auto pb-3 scrollbar-thin">
        {data.stages.map((col: any) => (
          <section key={col.stage} onDragOver={(e) => { e.preventDefault(); setOver(col.stage); }} onDragLeave={() => setOver(null)} onDrop={(e) => onDrop(e, col.stage)}
            className={cx('flex w-[268px] shrink-0 flex-col rounded-lg border bg-muted/50 transition-colors', over === col.stage ? 'border-primary bg-soft' : 'border-border')}>
            <header className="flex items-center gap-2 px-3 pb-2 pt-3">
              <span className={cx('size-2 rounded-full', STAGE_UI[col.stage].dot)} />
              <h3 className="text-[13px] font-semibold">{STAGE_UI[col.stage].label}</h3>
              <span className="text-[12px] text-muted-foreground tabular">{col.count}</span>
              {col.value > 0 && <span className="ml-auto text-[12px] font-semibold text-muted-foreground tabular">{fmtMoney(col.value)}</span>}
            </header>
            <div className="flex min-h-[120px] flex-col gap-2 px-2 pb-2">
              {col.leads.map((l: any) => (
                <article key={l.id} draggable onDragStart={() => setDrag(l.id)} onDragEnd={() => setDrag(null)} onClick={() => onOpen(l.id)}
                  className={cx('cursor-pointer rounded-md border border-border bg-card p-3 shadow-xs transition-shadow hover:shadow-md', drag === l.id && 'opacity-50')}>
                  <p className="truncate text-[13.5px] font-semibold">{l.company ?? l.name}</p>
                  <p className="truncate text-[12.5px] text-muted-foreground">{l.company ? l.name : l.email}</p>
                  {(l.aiCategory || l.requirement) && <p className="mt-1.5 line-clamp-2 text-[12px] text-muted-foreground">{l.requirement ?? l.aiCategory}</p>}
                  <div className="mt-2.5 flex items-center justify-between gap-2 text-[11.5px] text-muted-foreground">
                    <span className="truncate">{SOURCE[l.source]}{showCustomer && l.customerName ? ` · ${l.customerName}` : ''}</span>
                    {l.dealValue ? <span className="font-semibold text-foreground tabular">{fmtMoney(l.dealValue, l.currency)}</span> : l.nextFollowUpAt ? <span className={cx('tabular', new Date(l.nextFollowUpAt) < new Date() && 'text-error')}>{fmtDate(l.nextFollowUpAt)}</span> : null}
                  </div>
                </article>
              ))}
              {!col.leads.length && <p className="px-1 py-4 text-center text-[12px] text-muted-foreground/80">Drop leads here</p>}
            </div>
          </section>
        ))}
      </div>
      {qualify && <QualifyModal lead={qualify.lead} onClose={() => setQualify(null)} onConfirm={async (req) => { const { lead, stage } = qualify; setQualify(null); if (req !== lead.requirement) await api.patch(`/leads/${lead.id}`, { requirement: req }); move({ ...lead, requirement: req }, stage, { requirementConfirmed: true }); }} />}
      {lose && <LostModal onClose={() => setLose(null)} onConfirm={(lostReason) => { const l = lose; setLose(null); move(l, 'LOST', { lostReason }); }} />}
    </>
  );
}

function QualifyModal({ lead, onClose, onConfirm }: { lead: any; onClose: () => void; onConfirm: (req: string) => void }) {
  const [req, setReq] = useState(lead.requirement ?? '');
  const [ok, setOk] = useState(false);
  return (
    <Modal open onClose={onClose} title={`Qualify ${lead.name}`} description="A lead is qualified only when the business requirement has been confirmed with them."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!ok || req.trim().length < 5} onClick={() => onConfirm(req.trim())}>Qualify</Button></>}>
      <div className="flex flex-col gap-3">
        <Field label="Confirmed requirement"><Textarea rows={3} value={req} onChange={(e) => setReq(e.target.value)} /></Field>
        <Checkbox checked={ok} onChange={setOk} label="I confirmed this requirement with the lead" />
      </div>
    </Modal>
  );
}

function LostModal({ onClose, onConfirm }: { onClose: () => void; onConfirm: (r: string) => void }) {
  const [r, setR] = useState('');
  const reasons = ['Chose another vendor', 'No budget', 'Timing not right', 'No response', 'Not a fit'];
  return (
    <Modal open onClose={onClose} title="Mark as lost" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="danger" disabled={r.trim().length < 3} onClick={() => onConfirm(r.trim())}>Mark lost</Button></>}>
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap gap-1.5">{reasons.map((x) => <button key={x} onClick={() => setR(x)} className={cx('rounded-md border px-2.5 py-1 text-[12.5px]', r === x ? 'border-primary bg-soft' : 'border-border hover:bg-muted')}>{x}</button>)}</div>
        <Field label="Reason"><Input value={r} onChange={(e) => setR(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

export function LeadDrawer({ id, onClose, onChanged, portal }: { id: string; onClose: () => void; onChanged?: () => void; portal?: boolean }) {
  const { data, reload } = useApi<any>(`/leads/${id}`);
  const { user } = useSession();
  const toast = useToast();
  const [modal, setModal] = useState<null | 'email' | 'note' | 'meeting' | 'task' | 'qualify' | 'lost' | 'erase'>(null);
  const [value, setValue] = useState('');
  const lead = data?.lead;
  useEffect(() => { if (lead) setValue(lead.dealValue ? String(lead.dealValue) : ''); }, [lead?.id, lead?.dealValue]);
  const refresh = () => { reload(); onChanged?.(); };
  const stage = async (s: string, extra: any = {}) => {
    if (!lead.qualifiedAt && !['NEW_ENQUIRY', 'LOST'].includes(s) && !extra.requirementConfirmed) return setModal('qualify');
    if (s === 'LOST' && !extra.lostReason) return setModal('lost');
    try { await api.post(`/leads/${id}/stage`, { stage: s, ...extra }); toast.success(`Moved to ${STAGE_UI[s].label}`); refresh(); } catch (e: any) { toast.error('Not moved', e.message); }
  };
  const saveValue = async () => { try { await api.patch(`/leads/${id}`, { dealValue: value ? Number(value) : null }); toast.success('Deal value saved'); refresh(); } catch (e: any) { toast.error('Not saved', e.message); } };
  const enquiry = data?.enquiries?.[0];
  const summary = data?.activities?.find((a: any) => a.kind === 'SYSTEM' && a.body.startsWith('AI summary'));

  return (
    <Drawer open onClose={onClose} width={640}
      title={lead ? <span className="flex items-center gap-2">{lead.name}{lead.company && <span className="font-normal text-muted-foreground">· {lead.company}</span>}</span> : 'Lead'}
      subtitle={lead && <span className="flex flex-wrap items-center gap-2"><Status tone={STAGE_UI[lead.stage].tone}>{STAGE_UI[lead.stage].label}</Status>{SOURCE[lead.source]}{lead.campaign ? ` · ${lead.campaign}` : ''} · {timeAgo(lead.createdAt)}</span>}>
      {!lead ? <RowsSkeleton rows={5} /> : (
        <>
          <div className="flex flex-wrap gap-2 border-b border-border px-5 py-3">
            <Button size="sm" variant="primary" icon={<Mail className="size-4" />} disabled={!lead.email} onClick={() => setModal('email')}>Email</Button>
            {lead.phone && <a href={`tel:${lead.phone.replace(/[^\d+]/g, '')}`}><Button size="sm" icon={<Phone className="size-4" />}>Call</Button></a>}
            <Button size="sm" icon={<CalendarPlus className="size-4" />} onClick={() => setModal('meeting')}>Meeting</Button>
            <Button size="sm" icon={<ListTodo className="size-4" />} onClick={() => setModal('task')}>Follow-up</Button>
            <Button size="sm" variant="ghost" icon={<StickyNote className="size-4" />} onClick={() => setModal('note')}>Note</Button>
          </div>

          <DrawerSection title="Stage">
            <div className="flex flex-wrap gap-1.5">
              {STAGES.map((s) => <button key={s} onClick={() => stage(s)} className={cx('h-7 rounded-md border px-2.5 text-[12.5px] font-semibold transition-colors', lead.stage === s ? 'border-primary bg-primary text-primary-foreground' : 'border-border hover:bg-muted')}>{STAGE_UI[s].label}</button>)}
            </div>
            {lead.lostReason && lead.stage === 'LOST' && <p className="mt-2 text-[12.5px] text-muted-foreground">Lost: {lead.lostReason}</p>}
            <div className="mt-4 flex items-end gap-2">
              <Field label={`Estimated deal value (${lead.currency})`} className="w-48"><Input type="number" min={0} value={value} onChange={(e) => setValue(e.target.value)} className="tabular" /></Field>
              <Button size="md" onClick={saveValue} disabled={String(lead.dealValue ?? '') === value}>Save</Button>
              {!['WON', 'LOST'].includes(lead.stage) && <><Button size="md" variant="ghost" icon={<Trophy className="size-4 text-success" />} onClick={() => stage('WON')}>Won</Button><Button size="md" variant="ghost" icon={<XCircle className="size-4" />} onClick={() => stage('LOST')}>Lost</Button></>}
            </div>
          </DrawerSection>

          <DrawerSection title="Requirement">
            <p className="text-[14px] leading-relaxed">{lead.requirement ?? <span className="text-muted-foreground">Not recorded yet.</span>}</p>
            {lead.aiSummary && <p className="mt-2 flex gap-1.5 rounded-md bg-soft px-2.5 py-2 text-[13px] text-accent-foreground"><Sparkles className="mt-0.5 size-3.5 shrink-0" /><span>{lead.aiSummary}{lead.aiCategory ? ` · ${lead.aiCategory}` : ''}</span></p>}
            <div className="mt-3"><KeyValues items={[['Email', lead.email ? <a href={`mailto:${lead.email}`} className="hover:text-primary">{lead.email}</a> : null], ['Phone', lead.phone], ['Prefers', lead.preferredContact], ['Budget', lead.budgetRange], ['Assigned', lead.assignedTo?.name], ['Next follow-up', lead.nextFollowUpAt ? fmtDate(lead.nextFollowUpAt, true) : null]]} /></div>
          </DrawerSection>

          {enquiry && (
            <DrawerSection title="Original enquiry" aside={<span className="text-[12px] text-muted-foreground">{fmtDate(enquiry.createdAt, true)} · {enquiry.platform?.toLowerCase()}</span>}>
              <dl className="grid grid-cols-[minmax(110px,max-content)_1fr] gap-x-4 gap-y-1.5 text-[13.5px]">
                {Object.entries(enquiry.data as Record<string, string>).map(([k, v]) => {
                  const f = (enquiry.form?.fields as any[])?.find((x) => x.key === k);
                  return <div key={k} className="contents"><dt className="text-muted-foreground">{f?.label ?? k}</dt><dd className="whitespace-pre-wrap break-words">{v}</dd></div>;
                })}
              </dl>
              <p className="mt-2 flex items-start gap-1.5 text-[12px] text-muted-foreground"><CheckCircle2 className="mt-0.5 size-3 shrink-0 text-success" />Consented: “{enquiry.consentText}”</p>
              {summary?.meta?.suggestedReply && <button onClick={() => setModal('email')} className="mt-2 text-[12.5px] font-semibold text-primary hover:underline">Reply with the suggested answer</button>}
            </DrawerSection>
          )}

          {data.tasks.length > 0 && (
            <DrawerSection title="Tasks and meetings">
              <ul className="flex flex-col gap-1.5">
                {data.tasks.map((t: any) => (
                  <li key={t.id} className="flex items-center gap-2.5 text-[13.5px]">
                    <button aria-label={t.completedAt ? 'Mark not done' : 'Mark done'} onClick={async () => { await api.patch(`/leads/tasks/${t.id}`, { completed: !t.completedAt }); refresh(); }}>{t.completedAt ? <CheckCircle2 className="size-4 text-success" /> : <Circle className="size-4 text-muted-foreground" />}</button>
                    <span className={cx('flex-1', t.completedAt && 'text-muted-foreground line-through')}>{t.kind === 'MEETING' ? 'Meeting: ' : ''}{t.title}</span>
                    <span className={cx('text-[12.5px] tabular', !t.completedAt && new Date(t.dueAt) < new Date() ? 'text-error' : 'text-muted-foreground')}>{fmtDate(t.dueAt, true)}</span>
                    {t.kind === 'MEETING' && <a href={`/api/leads/tasks/${t.id}/ics`} title="Add to calendar" className="text-muted-foreground hover:text-foreground"><Download className="size-3.5" /></a>}
                  </li>
                ))}
              </ul>
            </DrawerSection>
          )}

          <DrawerSection title="Communication" aside={data.threads.length > 0 && <Link to={portal ? `/portal/inbox?thread=${data.threads[0].id}` : `/inbox?customer=${lead.customerId}&thread=${data.threads[0].id}`} className="text-[12.5px] font-semibold text-primary hover:underline">Open in inbox</Link>}>
            {!data.threads.length && <p className="text-[13px] text-muted-foreground">No emails yet.</p>}
            <ol className="flex flex-col gap-2">
              {data.threads.flatMap((t: any) => t.messages).slice(-6).map((m: any) => (
                <li key={m.id} className={cx('rounded-md border px-3 py-2 text-[13px]', m.direction === 'IN' ? 'border-border' : 'border-primary/15 bg-soft/50')}>
                  <p className="flex justify-between gap-2 text-[12px] text-muted-foreground"><span>{m.direction === 'IN' ? 'From lead' : 'Sent'} · {m.subject}</span><span>{timeAgo(m.sentAt ?? m.receivedAt ?? m.createdAt)}</span></p>
                  <p className="mt-0.5 line-clamp-3 whitespace-pre-wrap">{m.bodyText}</p>
                  {m.direction === 'OUT' && m.status !== 'SENT' && <p className="mt-1 text-[12px] text-warning">{m.status === 'UNCERTAIN' ? 'Not confirmed by the mail server' : m.status.toLowerCase()}</p>}
                </li>
              ))}
            </ol>
          </DrawerSection>

          {data.prospect && !portal && (
            <DrawerSection title="Discovered by Lead Finder">
              <ul className="flex flex-col gap-1">{(data.prospect.evidence ?? []).slice(0, 3).map((e: any) => <li key={e.url}><a href={e.url} target="_blank" rel="noreferrer noopener" className="flex items-center gap-1.5 text-[13px] hover:text-primary"><ExternalLink className="size-3" /><span className="truncate">{e.title}</span></a></li>)}</ul>
            </DrawerSection>
          )}

          <DrawerSection title="Activity">
            <ol className="relative ml-1 border-l border-border pl-4">
              {data.activities.map((a: any) => (
                <li key={a.id} className="relative pb-3 last:pb-0">
                  <span className="absolute -left-[20.5px] top-1.5 size-2 rounded-full border-2 border-card bg-border-strong" />
                  <p className="whitespace-pre-wrap text-[13px]">{a.kind === 'NOTE' ? <><span className="font-semibold">{a.actor?.name ?? 'Note'}:</span> {a.body}</> : a.body}</p>
                  <p className="text-[11.5px] text-muted-foreground">{timeAgo(a.createdAt)}{a.actor && a.kind !== 'NOTE' ? ` · ${a.actor.name}` : ''}</p>
                </li>
              ))}
            </ol>
            {(user?.role === 'CUSTOMER' || user?.role === 'SUPER_ADMIN') && <button onClick={() => setModal('erase')} className="mt-4 flex items-center gap-1 text-[12px] text-muted-foreground hover:text-error"><Trash2 className="size-3" />Erase this person's data on request</button>}
          </DrawerSection>

          {modal === 'email' && <EmailModal lead={lead} mailbox={data.mailbox} suggested={summary?.meta?.suggestedReply} onClose={() => setModal(null)} onSent={() => { setModal(null); refresh(); }} />}
          {modal === 'note' && <NoteModal id={id} onClose={() => setModal(null)} onSaved={() => { setModal(null); refresh(); }} />}
          {(modal === 'meeting' || modal === 'task') && <TaskModal id={id} kind={modal === 'meeting' ? 'MEETING' : 'FOLLOW_UP'} lead={lead} onClose={() => setModal(null)} onSaved={() => { setModal(null); refresh(); }} />}
          {modal === 'qualify' && <QualifyModal lead={lead} onClose={() => setModal(null)} onConfirm={async (req) => { setModal(null); if (req !== lead.requirement) await api.patch(`/leads/${id}`, { requirement: req }); stage('QUALIFIED', { requirementConfirmed: true }); }} />}
          {modal === 'lost' && <LostModal onClose={() => setModal(null)} onConfirm={(lostReason) => { setModal(null); stage('LOST', { lostReason }); }} />}
          {modal === 'erase' && <Modal open onClose={() => setModal(null)} title="Erase personal data?" description="Name, email, phone, enquiry answers, notes and email text for this lead are removed permanently. The anonymised record stays in reports. This cannot be undone."
            footer={<><Button onClick={() => setModal(null)}>Cancel</Button><Button variant="danger" onClick={async () => { await api.post(`/leads/${id}/erase`); setModal(null); toast.success('Personal data erased'); refresh(); }}>Erase permanently</Button></>} />}
        </>
      )}
    </Drawer>
  );
}

function EmailModal({ lead, mailbox, suggested, onClose, onSent }: { lead: any; mailbox: any; suggested?: string; onClose: () => void; onSent: () => void }) {
  const [subject, setSubject] = useState(`Re: your enquiry${lead.company ? ` – ${lead.company}` : ''}`);
  const [body, setBody] = useState(suggested ?? `Hi ${lead.name.split(' ')[0]},\n\n`);
  const [busy, setBusy] = useState(false);
  const [rid] = useState(() => crypto.randomUUID());
  const toast = useToast();
  const send = async () => {
    setBusy(true);
    try {
      const r = await api.post('/inbox/compose', { leadId: lead.id, subject, body, requestId: rid });
      if (r.message.status === 'SENT') toast.success('Email sent', 'The mail server accepted it.');
      else if (r.message.status === 'UNCERTAIN') toast.info('Sent but not confirmed', 'Check the Sent folder before sending again.');
      else { toast.error('Not sent', r.message.error); return; }
      onSent();
    } catch (e: any) { toast.error('Not sent', e.message); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} width={600} title={`Email ${lead.name}`} description={mailbox?.status === 'CONNECTED' ? `From ${mailbox.account} to ${lead.email}` : 'The sending mailbox is not connected.'}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} disabled={mailbox?.status !== 'CONNECTED' || body.trim().length < 2} onClick={send} icon={<Send className="size-4" />}>Send</Button></>}>
      <div className="flex flex-col gap-3"><Field label="Subject"><Input value={subject} onChange={(e) => setSubject(e.target.value)} /></Field><Field label="Message"><Textarea rows={9} value={body} onChange={(e) => setBody(e.target.value)} /></Field></div>
    </Modal>
  );
}

function NoteModal({ id, onClose, onSaved }: { id: string; onClose: () => void; onSaved: () => void }) {
  const [body, setBody] = useState('');
  const [kind, setKind] = useState<'NOTE' | 'CALL'>('NOTE');
  return (
    <Modal open onClose={onClose} title="Add a note" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!body.trim()} onClick={async () => { await api.post(`/leads/${id}/notes`, { body, kind }); onSaved(); }}>Save</Button></>}>
      <div className="flex flex-col gap-3"><Segmented value={kind} onChange={setKind} items={[{ value: 'NOTE', label: 'Note' }, { value: 'CALL', label: 'Call log' }]} /><Textarea rows={5} value={body} onChange={(e) => setBody(e.target.value)} placeholder={kind === 'CALL' ? 'What did you discuss?' : 'Write a note for the team'} /></div>
    </Modal>
  );
}

function TaskModal({ id, kind, lead, onClose, onSaved }: { id: string; kind: 'MEETING' | 'FOLLOW_UP'; lead: any; onClose: () => void; onSaved: () => void }) {
  const tomorrow = new Date(Date.now() + 86400_000); tomorrow.setHours(11, 0, 0, 0);
  const [t, setT] = useState({ title: kind === 'MEETING' ? `Meeting with ${lead.name}` : `Follow up with ${lead.name}`, dueAt: toLocalInput(tomorrow), durationMin: '30', location: '' });
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    try { await api.post(`/leads/${id}/tasks`, { kind, title: t.title, dueAt: new Date(t.dueAt).toISOString(), ...(kind === 'MEETING' ? { durationMin: Number(t.durationMin), location: t.location || undefined } : {}) }); onSaved(); }
    catch (e: any) { setErr(e.message); }
  };
  return (
    <Modal open onClose={onClose} title={kind === 'MEETING' ? 'Schedule a meeting' : 'Create a follow-up'} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" onClick={save} icon={<Plus className="size-4" />}>Save</Button></>}>
      <div className="flex flex-col gap-3">
        {err && <p className="text-[13px] text-error">{err}</p>}
        <Field label="Title"><Input value={t.title} onChange={(e) => setT({ ...t, title: e.target.value })} /></Field>
        <div className="grid grid-cols-2 gap-3"><Field label="When"><Input type="datetime-local" value={t.dueAt} onChange={(e) => setT({ ...t, dueAt: e.target.value })} /></Field>{kind === 'MEETING' && <Field label="Length"><Select value={t.durationMin} onChange={(e) => setT({ ...t, durationMin: e.target.value })}>{['15', '30', '45', '60', '90'].map((m) => <option key={m} value={m}>{m} minutes</option>)}</Select></Field>}</div>
        {kind === 'MEETING' && <Field label="Location or link"><Input value={t.location} onChange={(e) => setT({ ...t, location: e.target.value })} placeholder="Office, phone or video link" /></Field>}
        {kind === 'MEETING' && <p className="text-[12.5px] text-muted-foreground">After saving, download the calendar invitation from the lead's tasks.</p>}
      </div>
    </Modal>
  );
}

export function useLeadParam() {
  const [open, setOpen] = useState<string | null>(() => new URLSearchParams(window.location.search).get('lead'));
  return useMemo(() => ({ open, setOpen }), [open]);
}
