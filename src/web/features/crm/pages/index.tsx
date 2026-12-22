import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { AgencyPage } from '../../../shared/layout/AppShell';
import { useScope } from '../../../shared/layout/scope';
import { PageHeader } from '../../../shared/layout/PageHeader';
import { Button, Field, Input, Segmented, Textarea } from '../../../shared/ui/core';
import { Modal } from '../../../shared/ui/overlay';
import { LeadsTable, PipelineBoard, LeadDrawer } from '../../../shared/components/crm';
import { api } from '../../../shared/lib/api';

export default function CrmPage() {
  return <AgencyPage title="CRM"><Crm /></AgencyPage>;
}

function Crm() {
  const { customerId, customer } = useScope();
  const [params, setParams] = useSearchParams();
  const view = (params.get('view') as 'pipeline' | 'leads' | 'enquiries') || 'pipeline';
  const setView = (v: string) => { const p = new URLSearchParams(params); p.set('view', v); setParams(p); };
  const open = params.get('lead');
  const setOpen = (id: string | null) => { const p = new URLSearchParams(params); if (id) p.set('lead', id); else p.delete('lead'); setParams(p); };
  const [k, setK] = useState(0);
  const [adding, setAdding] = useState(false);
  return (
    <>
      <PageHeader title="CRM" description={customer ? `${customer.name} · enquiries, qualified leads and deals` : 'Enquiries, qualified leads and deals across your customers'}
        actions={<>
          <Segmented value={view} onChange={setView} items={[{ value: 'pipeline', label: 'Pipeline' }, { value: 'leads', label: 'Leads' }, { value: 'enquiries', label: 'New enquiries' }]} />
          {customerId && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setAdding(true)}>Add lead</Button>}
        </>} />
      {view === 'pipeline' && <PipelineBoard key={k} customerId={customerId} onOpen={setOpen} showCustomer={!customerId} />}
      {view === 'leads' && <LeadsTable key={k} customerId={customerId} view="all" onOpen={setOpen} showCustomer={!customerId} />}
      {view === 'enquiries' && <LeadsTable key={k} customerId={customerId} view="enquiries" onOpen={setOpen} showCustomer={!customerId} />}
      {open && <LeadDrawer id={open} onClose={() => setOpen(null)} onChanged={() => setK((x) => x + 1)} />}
      {adding && customerId && <AddLead customerId={customerId} onClose={() => setAdding(false)} onSaved={(id) => { setAdding(false); setK((x) => x + 1); setOpen(id); }} />}
    </>
  );
}

export function AddLead({ customerId, onClose, onSaved }: { customerId?: string; onClose: () => void; onSaved: (id: string) => void }) {
  const [f, setF] = useState({ name: '', company: '', email: '', phone: '', requirement: '' });
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    try { const r = await api.post('/leads', { ...(customerId ? { customerId } : {}), name: f.name, ...(f.company ? { company: f.company } : {}), ...(f.email ? { email: f.email } : {}), ...(f.phone ? { phone: f.phone } : {}), ...(f.requirement ? { requirement: f.requirement } : {}) }); onSaved(r.lead.id); }
    catch (e: any) { setErr(e.message); }
  };
  return (
    <Modal open onClose={onClose} title="Add a lead" description="For referrals, calls and walk-ins." footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!f.name.trim()} onClick={save}>Add lead</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        {err && <p className="text-[13px] text-error sm:col-span-2">{err}</p>}
        <Field label="Name"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Company"><Input value={f.company} onChange={(e) => setF({ ...f, company: e.target.value })} /></Field>
        <Field label="Email"><Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
        <Field label="Phone"><Input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
        <Field label="Requirement" className="sm:col-span-2"><Textarea rows={3} value={f.requirement} onChange={(e) => setF({ ...f, requirement: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}
