import type React from 'react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Search, Mail, Inbox as InboxIcon } from 'lucide-react';
import { LinkedinIcon as Linkedin, FacebookIcon as Facebook, InstagramIcon as Instagram } from '../../../shared/ui/platform-icons';
import { AgencyPage } from '../../../shared/layout/AppShell';
import { PageHeader } from '../../../shared/layout/PageHeader';
import { useScope, type CustomerLite } from '../../../shared/layout/scope';
import { useSession } from '../../../shared/lib/session';
import { Avatar, Button, Empty, Input, Segmented, Status, cx } from '../../../shared/ui/core';
import { DataTable, type Column } from '../../../shared/ui/table';
import { RowsSkeleton } from '../../../shared/ui/skeleton';

export default function CustomersPage() {
  return <AgencyPage title="Customers"><Customers /></AgencyPage>;
}

const STATUS: Record<string, { label: string; tone: any }> = {
  ACTIVE: { label: 'Active', tone: 'success' }, ONBOARDING: { label: 'Onboarding', tone: 'warning' }, PAUSED: { label: 'Paused', tone: 'neutral' }, ARCHIVED: { label: 'Archived', tone: 'neutral' },
};

function ConnDots({ c }: { c: CustomerLite }) {
  const s = (k: string) => c.connections.find((x) => x.kind === k)?.status;
  const dot = (k: string, Icon: React.ComponentType<{ className?: string }>, label: string) => {
    const st = s(k);
    return <span title={`${label}: ${st ? st.toLowerCase() : 'not connected'}`} className={cx('flex size-6 items-center justify-center rounded-md', st === 'CONNECTED' ? 'bg-success-soft text-success' : st === 'ERROR' || st === 'EXPIRED' ? 'bg-error-soft text-error' : 'bg-muted text-muted-foreground/60')}><Icon className="size-3.5" /></span>;
  };
  return <span className="flex gap-1">{dot('LINKEDIN', Linkedin, 'LinkedIn')}{dot('FACEBOOK', Facebook, 'Facebook')}{dot('INSTAGRAM', Instagram, 'Instagram')}{dot('SMTP', Mail, 'Sender email')}{dot('IMAP', InboxIcon, 'Reply mailbox')}</span>;
}

function Customers() {
  const { customers, loading } = useScope();
  const { user } = useSession();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<'all' | 'ACTIVE' | 'ONBOARDING'>('all');
  const rows = useMemo(() => customers.filter((c) => (filter === 'all' || c.status === filter) && `${c.name} ${c.industry}`.toLowerCase().includes(q.toLowerCase())), [customers, q, filter]);

  const columns: Column<CustomerLite>[] = [
    { key: 'name', header: 'Customer', cell: (c) => (
      <span className="flex items-center gap-3"><Avatar name={c.name} src={c.logoUrl} size={30} /><span className="min-w-0"><span className="block truncate font-semibold">{c.name}</span><span className="block truncate text-[12.5px] text-muted-foreground">{c.website ? new URL(c.website).hostname : c.industry}</span></span></span>
    ) },
    { key: 'industry', header: 'Industry', hideBelow: 'md', cell: (c) => <span className="text-muted-foreground">{c.industry}</span> },
    { key: 'team', header: 'Team', hideBelow: 'lg', cell: (c) => c.team.length ? <span className="flex -space-x-1.5">{c.team.slice(0, 4).map((t) => <Avatar key={t.id} name={t.name} size={24} className="ring-2 ring-card" />)}</span> : <span className="text-[12.5px] text-warning">Unassigned</span> },
    { key: 'conn', header: 'Accounts', hideBelow: 'md', cell: (c) => <ConnDots c={c} /> },
    { key: 'scheduled', header: 'Scheduled', align: 'right', hideBelow: 'lg', cell: (c) => <span className="tabular">{c.scheduled}</span> },
    { key: 'leads', header: 'Leads · 30d', align: 'right', cell: (c) => <span className="font-semibold tabular">{c.leads30d}</span> },
    { key: 'status', header: 'Status', cell: (c) => <Status tone={STATUS[c.status]?.tone}>{c.status === 'ONBOARDING' ? `Onboarding · step ${Math.min(c.onboardingStep, 5)}/5` : STATUS[c.status]?.label}</Status> },
  ];

  return (
    <>
      <PageHeader title="Customers" description={`${customers.length} enrolled businesses`}
        actions={user?.role === 'SUPER_ADMIN' && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => navigate('/customers/enroll')}>Enroll customer</Button>} />
      <div className="surface overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2.5">
          <div className="w-full max-w-[280px]"><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search customers" leading={<Search className="size-3.5" />} className="h-8" /></div>
          <div className="ml-auto"><Segmented value={filter} onChange={setFilter} items={[{ value: 'all', label: 'All' }, { value: 'ACTIVE', label: 'Active' }, { value: 'ONBOARDING', label: 'Onboarding' }]} /></div>
        </div>
        {loading && !customers.length ? <RowsSkeleton /> : (
          <DataTable rows={rows} columns={columns} onRowClick={(c) => navigate(c.status === 'ONBOARDING' ? `/customers/enroll?id=${c.id}` : `/customers/${c.id}`)}
            empty={<Empty title={customers.length ? 'No customer matches' : 'No customers yet'} action={!customers.length && user?.role === 'SUPER_ADMIN' ? <Button variant="primary" onClick={() => navigate('/customers/enroll')}>Enroll the first customer</Button> : undefined}>{customers.length ? 'Try a different search.' : 'Enroll a business to start creating content and capturing leads for it.'}</Empty>} />
        )}
      </div>
    </>
  );
}
