import { useNavigate, useSearchParams } from 'react-router-dom';
import { Plus, Send, FileText } from 'lucide-react';
import { useState } from 'react';
import { AgencyPage } from '../../../shared/layout/AppShell';
import { useScope } from '../../../shared/layout/scope';
import { PageHeader } from '../../../shared/layout/PageHeader';
import { useApi } from '../../../shared/lib/useApi';
import { qs } from '../../../shared/lib/api';
import { Button, Empty, Status, Tabs } from '../../../shared/ui/core';
import { DataTable, type Column } from '../../../shared/ui/table';
import { RowsSkeleton } from '../../../shared/ui/skeleton';
import { fmtDate } from '../../../shared/lib/format';
import { TemplateLibrary } from '../components/TemplateLibrary';

export const CAMPAIGN_STATUS: Record<string, { label: string; tone: any }> = {
  DRAFT: { label: 'Draft', tone: 'neutral' }, APPROVED: { label: 'Approved', tone: 'info' }, RUNNING: { label: 'Sending', tone: 'success' },
  PAUSED: { label: 'Paused', tone: 'warning' }, STOPPED: { label: 'Stopped', tone: 'neutral' }, COMPLETED: { label: 'Completed', tone: 'primary' },
};

export default function CampaignsPage() {
  return <AgencyPage title="Email Campaigns"><Campaigns /></AgencyPage>;
}

function Campaigns() {
  const { customerId, customer } = useScope();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'templates' ? 'templates' : 'campaigns';
  const { data, loading } = useApi<any>(`/campaigns${qs({ customerId })}`);
  const [, setX] = useState(0);
  const cols: Column<any>[] = [
    { key: 'name', header: 'Campaign', cell: (c) => <span className="min-w-0"><span className="block truncate font-semibold">{c.name}</span>{!customerId && <span className="block truncate text-[12.5px] text-muted-foreground">{c.customerName}</span>}</span> },
    { key: 'rec', header: 'Prospects', align: 'right', cell: (c) => <span className="tabular">{c.recipients}</span> },
    { key: 'sent', header: 'Sent', align: 'right', cell: (c) => <span className="tabular">{c.sent}</span> },
    { key: 'rep', header: 'Replies', align: 'right', cell: (c) => <span className="font-semibold tabular">{c.replied}</span> },
    { key: 'bnc', header: 'Bounced', align: 'right', hideBelow: 'lg', cell: (c) => <span className="tabular text-muted-foreground">{c.bounced}</span> },
    { key: 'uns', header: 'Unsubscribed', align: 'right', hideBelow: 'lg', cell: (c) => <span className="tabular text-muted-foreground">{c.unsubscribed}</span> },
    { key: 'start', header: 'Starts', hideBelow: 'md', cell: (c) => <span className="text-muted-foreground">{c.startAt ? fmtDate(c.startAt, true) : '—'}</span> },
    { key: 'status', header: 'Status', cell: (c) => <Status tone={CAMPAIGN_STATUS[c.status]?.tone}>{CAMPAIGN_STATUS[c.status]?.label}</Status> },
  ];
  return (
    <>
      <PageHeader title="Email Campaigns" description={customer ? `${customer.name} · personalised outreach from the customer's own mailbox, approved before anything is sent` : 'Personalised outreach from each customer\'s own mailbox, approved before anything is sent'}
        actions={<Button variant="primary" icon={<Plus className="size-4" />} onClick={() => navigate(`/campaigns/new${customerId ? `?customer=${customerId}` : ''}`)}>Create campaign</Button>} />
      <Tabs value={tab} onChange={(t) => { const p = new URLSearchParams(params); p.set('tab', t); setParams(p); setX((x) => x + 1); }} className="mb-5" items={[{ value: 'campaigns', label: 'Campaigns' }, { value: 'templates', label: 'Template library' }]} />
      {tab === 'campaigns' ? (
        <div className="surface overflow-hidden">
          {loading && !data ? <RowsSkeleton /> : <DataTable rows={data?.campaigns ?? []} columns={cols} onRowClick={(c) => navigate(`/campaigns/${c.id}?customer=${c.customerId}`)}
            empty={<Empty icon={<Send className="size-4" />} title="No campaigns yet">Verify prospects in Lead Finder, then create a campaign from a template. Nothing is sent until you approve it.</Empty>} />}
        </div>
      ) : <TemplateLibrary customerId={customerId} />}
      <p className="mt-4 flex items-center gap-1.5 text-[12.5px] text-muted-foreground"><FileText className="size-3.5" />Only verified prospects with a checked business email can be added. Unsubscribes and bounces are suppressed for every campaign of that customer.</p>
    </>
  );
}
