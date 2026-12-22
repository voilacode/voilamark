import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { PortalPage } from '../../../shared/layout/AppShell';
import { PageHeader } from '../../../shared/layout/PageHeader';
import { useSession } from '../../../shared/lib/session';
import { Button, Tabs } from '../../../shared/ui/core';
import { LeadsTable, LeadDrawer } from '../../../shared/components/crm';
import { AddLead } from '../../crm/pages/index';

export default function PortalLeadsPage() {
  return <PortalPage title="Leads"><PortalLeads /></PortalPage>;
}

function PortalLeads() {
  const { customer } = useSession();
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as 'enquiries' | 'qualified' | 'all') || 'enquiries';
  const open = params.get('lead');
  const set = (k: string, v: string | null) => { const p = new URLSearchParams(params); if (v) p.set(k, v); else p.delete(k); setParams(p); };
  const [n, setN] = useState(0);
  const [adding, setAdding] = useState(false);
  return (
    <>
      <PageHeader title="Leads" description="New enquiries from your forms and interested replies from outreach. Open a lead to respond, schedule a meeting or record a deal."
        actions={<Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setAdding(true)}>Add lead</Button>} />
      <Tabs value={tab} onChange={(t) => set('tab', t)} className="mb-4" items={[{ value: 'enquiries', label: 'New enquiries' }, { value: 'qualified', label: 'Qualified' }, { value: 'all', label: 'All leads' }]} />
      <LeadsTable key={`${tab}${n}`} customerId={customer?.id ?? null} view={tab} onOpen={(id) => set('lead', id)} />
      {open && <LeadDrawer id={open} portal onClose={() => set('lead', null)} onChanged={() => setN((x) => x + 1)} />}
      {adding && <AddLead onClose={() => setAdding(false)} onSaved={(id) => { setAdding(false); setN((x) => x + 1); set('lead', id); }} />}
    </>
  );
}
