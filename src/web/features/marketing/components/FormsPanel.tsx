/**
 * Enquiry form builder: a list of the customer's forms with their public links, and a drawer
 * builder with a live branded preview.
 */
import { useState } from 'react';
import { Plus, Copy, ExternalLink, GripVertical, Trash2, FileInput } from 'lucide-react';
import { api } from '../../../shared/lib/api';
import { useApi } from '../../../shared/lib/useApi';
import { Button, Checkbox, Empty, Field, Input, Select, Textarea, Toggle, Status, ErrorNote, Segmented, cx } from '../../../shared/ui/core';
import { Drawer } from '../../../shared/ui/overlay';
import { DataTable, type Column } from '../../../shared/ui/table';
import { useToast } from '../../../shared/ui/toast';
import { fmtDate } from '../../../shared/lib/format';
import type { CustomerLite } from '../../../shared/layout/scope';

const DEFAULT_CONSENT = (name: string) => `I agree that ${name} may contact me about this enquiry by email or phone. My details will be used only for this purpose and I can ask for them to be deleted at any time.`;
const BUDGETS = ['Under ₹1 lakh', '₹1–5 lakh', '₹5–20 lakh', 'Above ₹20 lakh', 'Not sure yet'];
const CONTACT = ['Email', 'Phone', 'WhatsApp'];

export default function FormsPanel({ customer }: { customer: CustomerLite }) {
  const { data, reload } = useApi<any>(`/forms?customerId=${customer.id}`);
  const { data: detail } = useApi<any>(`/customers/${customer.id}`);
  const [editing, setEditing] = useState<any | null>(null);
  const toast = useToast();
  const copy = (u: string) => { navigator.clipboard.writeText(u); toast.success('Link copied'); };
  const cols: Column<any>[] = [
    { key: 'name', header: 'Form', cell: (f) => <span className="min-w-0"><span className="block font-semibold">{f.name}</span><span className="block truncate text-[12.5px] text-muted-foreground">{f.campaign || f.headline}</span></span> },
    { key: 'platform', header: 'Channel', hideBelow: 'md', cell: (f) => <span className="text-muted-foreground">{f.platform === 'LINKEDIN' ? 'LinkedIn' : f.platform.charAt(0) + f.platform.slice(1).toLowerCase()}</span> },
    { key: 'subs', header: 'Enquiries', align: 'right', cell: (f) => <span className="font-semibold tabular">{f.submissions}</span> },
    { key: 'link', header: 'Public link', hideBelow: 'lg', cell: (f) => (
      <span className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
        <code className="max-w-[220px] truncate rounded bg-muted px-1.5 py-0.5 text-[12px]">{f.url.replace(/^https?:\/\//, '')}</code>
        <button aria-label="Copy link" onClick={() => copy(f.url)} className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"><Copy className="size-3.5" /></button>
        <a aria-label="Open form" href={f.url} target="_blank" rel="noreferrer" className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"><ExternalLink className="size-3.5" /></a>
      </span>
    ) },
    { key: 'status', header: 'Status', cell: (f) => f.isActive ? <Status tone="success">Live</Status> : <Status>Off</Status> },
    { key: 'date', header: 'Created', hideBelow: 'xl', cell: (f) => <span className="text-muted-foreground">{fmtDate(f.createdAt)}</span> },
  ];
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] text-muted-foreground">Branded forms that work without a login. Attach one to any post; every submission lands in {customer.name}'s Leads.</p>
        <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setEditing({})}>New form</Button>
      </div>
      <div className="surface overflow-hidden">
        <DataTable rows={data?.forms ?? []} columns={cols} onRowClick={(f) => setEditing(f)} empty={<Empty icon={<FileInput className="size-4" />} title="No forms yet">Create a consultation or enquiry form, then attach it to LinkedIn posts.</Empty>} />
      </div>
      {editing && <FormBuilder customer={customer} services={(detail?.brand?.services ?? []).map((s: any) => s.name).filter(Boolean)} logoUrl={detail?.brand?.logoUrl} colors={detail?.brand?.colors ?? []} initial={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
    </>
  );
}

function FormBuilder({ customer, services, logoUrl, colors, initial, onClose, onSaved }: { customer: CustomerLite; services: string[]; logoUrl?: string | null; colors: string[]; initial: any; onClose: () => void; onSaved: () => void }) {
  const isNew = !initial.id;
  const [f, setF] = useState({
    name: initial.name ?? 'Free consultation', campaign: initial.campaign ?? '', platform: initial.platform ?? 'LINKEDIN',
    headline: initial.headline ?? `Talk to ${customer.name}`, intro: initial.intro ?? 'Tell us what you need. We reply within one working day.',
    submitLabel: initial.submitLabel ?? 'Request a consultation', successMessage: initial.successMessage ?? 'Thank you. We have your details and will be in touch within one working day.',
    consentText: initial.consentText ?? DEFAULT_CONSENT(customer.name), isActive: initial.isActive ?? true,
  });
  const [fields, setFields] = useState<any[]>(initial.fields ?? [
    { key: 'fullName', type: 'text', label: 'Full name', required: true },
    { key: 'company', type: 'text', label: 'Company name', required: false },
    { key: 'email', type: 'email', label: 'Business email', required: true },
    { key: 'phone', type: 'tel', label: 'Phone number', required: false },
    ...(services.length ? [{ key: 'service', type: 'select', label: 'Required service', required: false, options: services }] : []),
    { key: 'requirements', type: 'textarea', label: 'Project requirements', required: true },
  ]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const has = (k: string) => fields.some((x) => x.key === k);
  const toggle = (k: string, def: any) => setFields(has(k) ? fields.filter((x) => x.key !== k) : [...fields, def]);
  const STD: Array<[string, any]> = [
    ['fullName', { key: 'fullName', type: 'text', label: 'Full name', required: true }],
    ['company', { key: 'company', type: 'text', label: 'Company name', required: false }],
    ['email', { key: 'email', type: 'email', label: 'Business email', required: true }],
    ['phone', { key: 'phone', type: 'tel', label: 'Phone number', required: false }],
    ['service', { key: 'service', type: 'select', label: 'Required service', required: false, options: services.length ? services : ['General enquiry'] }],
    ['requirements', { key: 'requirements', type: 'textarea', label: 'Project requirements', required: true }],
    ['budget', { key: 'budget', type: 'select', label: 'Budget range (optional)', required: false, options: BUDGETS }],
    ['contactMethod', { key: 'contactMethod', type: 'radio', label: 'Preferred contact method', required: false, options: CONTACT }],
  ];
  const custom = fields.filter((x) => x.key.startsWith('q_'));
  const save = async () => {
    setBusy(true); setErr(null);
    try {
      const body = { ...f, campaign: f.campaign || null, fields };
      if (isNew) await api.post('/forms', { ...body, customerId: customer.id }); else await api.put(`/forms/${initial.id}`, body);
      onSaved();
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  const brand = colors[0] ?? '#5145CD';

  return (
    <Drawer open onClose={onClose} width={1040} title={isNew ? 'New enquiry form' : f.name} subtitle={isNew ? `For ${customer.name}` : initial.url}
      footer={<><span className="mr-auto flex items-center gap-2 text-[13px]"><Toggle checked={f.isActive} onChange={(isActive) => setF({ ...f, isActive })} label="Live" />{f.isActive ? 'Accepting enquiries' : 'Switched off'}</span><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} onClick={save}>{isNew ? 'Create form' : 'Save form'}</Button></>}>
      <div className="grid min-h-full lg:grid-cols-[minmax(0,1fr)_420px]">
        <div className="flex flex-col gap-5 p-5">
          {err && <ErrorNote>{err}</ErrorNote>}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Form name"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
            <Field label="Campaign" hint="Shown with every enquiry from this form."><Input value={f.campaign} onChange={(e) => setF({ ...f, campaign: e.target.value })} placeholder="March health check-ups" /></Field>
          </div>
          <Field label="Channel"><Segmented value={f.platform} onChange={(platform) => setF({ ...f, platform })} items={[{ value: 'LINKEDIN', label: 'LinkedIn' }, { value: 'WEBSITE', label: 'Website' }, { value: 'EMAIL', label: 'Email' }, { value: 'OTHER', label: 'Other' }]} /></Field>
          <Field label="Headline"><Input value={f.headline} onChange={(e) => setF({ ...f, headline: e.target.value })} /></Field>
          <Field label="Introduction"><Textarea rows={2} value={f.intro} onChange={(e) => setF({ ...f, intro: e.target.value })} /></Field>
          <div>
            <p className="mb-2 text-[13px] font-semibold">Fields</p>
            <div className="divide-y divide-border rounded-lg border border-border">
              {STD.map(([k, def]) => {
                const cur = fields.find((x) => x.key === k);
                return (
                  <div key={k} className="flex items-center gap-3 px-3 py-2">
                    <Checkbox checked={!!cur} onChange={() => toggle(k, def)} label={def.label} />
                    {cur && <label className="ml-auto flex items-center gap-2 text-[12.5px] text-muted-foreground"><Toggle checked={!!cur.required} onChange={(required) => setFields(fields.map((x) => (x.key === k ? { ...x, required } : x)))} label={`${def.label} required`} />Required</label>}
                  </div>
                );
              })}
            </div>
          </div>
          <div>
            <div className="mb-2 flex items-center justify-between"><p className="text-[13px] font-semibold">Custom questions</p><Button size="xs" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => setFields([...fields, { key: `q_${Math.random().toString(36).slice(2, 7)}`, type: 'text', label: 'Your question', required: false }])}>Add question</Button></div>
            {!custom.length && <p className="text-[12.5px] text-muted-foreground">Ask anything specific to this campaign, e.g. “How many employees should be covered?”</p>}
            <div className="flex flex-col gap-2">
              {custom.map((q) => (
                <div key={q.key} className="flex items-center gap-2">
                  <GripVertical className="size-4 shrink-0 text-muted-foreground/50" />
                  <Input value={q.label} onChange={(e) => setFields(fields.map((x) => (x.key === q.key ? { ...x, label: e.target.value } : x)))} />
                  <div className="w-[140px] shrink-0"><Select value={q.type} onChange={(e) => setFields(fields.map((x) => (x.key === q.key ? { ...x, type: e.target.value } : x)))}><option value="text">Short answer</option><option value="textarea">Long answer</option></Select></div>
                  <button aria-label="Remove question" onClick={() => setFields(fields.filter((x) => x.key !== q.key))} className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-error"><Trash2 className="size-3.5" /></button>
                </div>
              ))}
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Button label"><Input value={f.submitLabel} onChange={(e) => setF({ ...f, submitLabel: e.target.value })} /></Field>
            <Field label="Thank-you message"><Input value={f.successMessage} onChange={(e) => setF({ ...f, successMessage: e.target.value })} /></Field>
          </div>
          <Field label="Consent to be contacted" hint="Visitors must tick this before submitting. It is stored with each enquiry."><Textarea rows={3} value={f.consentText} onChange={(e) => setF({ ...f, consentText: e.target.value })} /></Field>
        </div>
        <div className="border-t border-border bg-muted/40 p-5 lg:border-l lg:border-t-0">
          <p className="t-label mb-2">Live preview</p>
          <FormPreview name={customer.name} logoUrl={logoUrl} brand={brand} headline={f.headline} intro={f.intro} fields={fields} consent={f.consentText} submit={f.submitLabel} />
        </div>
      </div>
    </Drawer>
  );
}

function FormPreview({ name, logoUrl, brand, headline, intro, fields, consent, submit }: any) {
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-white text-[#172033] shadow-md">
      <div className="h-1.5" style={{ background: brand }} />
      <div className="p-5">
        <div className="mb-4 flex items-center gap-2">{logoUrl ? <img src={logoUrl} alt="" className="h-7 max-w-[120px] object-contain" /> : <span className="text-[13px] font-bold">{name}</span>}</div>
        <p className="text-[18px] font-bold leading-tight tracking-[-0.01em]">{headline}</p>
        {intro && <p className="mt-1 text-[12.5px] text-[#697386]">{intro}</p>}
        <div className="mt-4 flex flex-col gap-2.5">
          {fields.map((x: any) => (
            <div key={x.key}>
              <p className="mb-1 text-[11.5px] font-semibold">{x.label}{x.required && <span style={{ color: brand }}> *</span>}</p>
              {x.type === 'textarea' ? <div className="h-12 rounded-md border border-[#D9DEE7]" /> : x.type === 'radio' ? <div className="flex gap-3 text-[11.5px]">{(x.options ?? []).map((o: string) => <span key={o} className="flex items-center gap-1"><span className="size-3 rounded-full border border-[#D9DEE7]" />{o}</span>)}</div> : <div className={cx('h-8 rounded-md border border-[#D9DEE7]', x.type === 'select' && 'bg-[#F7F8FA]')} />}
            </div>
          ))}
          <p className="flex gap-2 text-[11px] leading-snug text-[#697386]"><span className="mt-0.5 size-3 shrink-0 rounded-[3px] border border-[#D9DEE7]" />{consent}</p>
          <div className="mt-1 flex h-9 items-center justify-center rounded-md text-[13px] font-semibold text-white" style={{ background: brand }}>{submit}</div>
        </div>
      </div>
    </div>
  );
}
