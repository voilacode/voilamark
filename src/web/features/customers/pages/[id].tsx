import { useParams, useSearchParams, Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, ExternalLink, PenLine } from 'lucide-react';
import { AgencyPage } from '../../../shared/layout/AppShell';
import { useApi } from '../../../shared/lib/useApi';
import { Avatar, Button, Status, Tabs, ErrorNote } from '../../../shared/ui/core';
import { PageSkeleton } from '../../../shared/ui/skeleton';
import { BusinessSection, BrandSection, AudienceSection, ConnectionsSection, ServicesSection, TeamSection, AnalysisPanel, type CustomerDetail } from '../components/sections';
import { useToast } from '../../../shared/ui/toast';

type Tab = 'profile' | 'brand' | 'audience' | 'connections' | 'services' | 'team';

export default function CustomerPage() {
  return <AgencyPage title="Customer"><Customer /></AgencyPage>;
}

function Customer() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab) || 'profile';
  const { data, error, reload } = useApi<CustomerDetail>(`/customers/${id}`);
  const { data: meta } = useApi<{ industries: string[] }>('/customers/meta');
  const toast = useToast();
  const navigate = useNavigate();
  if (error) return <ErrorNote>{error}</ErrorNote>;
  if (!data) return <PageSkeleton />;
  const c = data.customer;
  const saved = () => { reload(); toast.success('Saved'); };
  return (
    <>
      <Link to="/customers" className="mb-3 inline-flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground hover:text-foreground"><ArrowLeft className="size-3.5" /> Customers</Link>
      <div className="mb-4 flex flex-wrap items-center gap-4">
        <Avatar name={c.name} src={data.brand?.logoUrl} size={48} className="border border-border" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2"><h1 className="t-title">{c.name}</h1><Status tone={c.status === 'ACTIVE' ? 'success' : c.status === 'ONBOARDING' ? 'warning' : 'neutral'}>{c.status.toLowerCase()}</Status></div>
          <p className="text-[13.5px] text-muted-foreground">{c.industry}{c.website && <> · <a href={c.website} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 hover:text-foreground">{new URL(c.website).hostname}<ExternalLink className="size-3" /></a></>}</p>
        </div>
        <Button variant="primary" icon={<PenLine className="size-4" />} onClick={() => navigate(`/marketing?customer=${c.id}&create=1`)}>Create content</Button>
      </div>
      <Tabs value={tab} onChange={(t) => setParams({ tab: t })} className="mb-5" items={[
        { value: 'profile', label: 'Business' }, { value: 'brand', label: 'Brand' }, { value: 'audience', label: 'Audience' },
        { value: 'connections', label: 'Accounts' }, { value: 'services', label: 'Services & limits' }, { value: 'team', label: 'Team & logins' },
      ]} />
      <div className="flex flex-col gap-5">
        {tab === 'profile' && <><BusinessSection detail={data} industries={meta?.industries ?? []} onSaved={saved} /><AnalysisPanel detail={data} onApplied={reload} /></>}
        {tab === 'brand' && <BrandSection key={data.brand?.updatedAt} detail={data} onSaved={saved} />}
        {tab === 'audience' && <AudienceSection key={data.brand?.updatedAt} detail={data} onSaved={saved} />}
        {tab === 'connections' && <ConnectionsSection detail={data} onChanged={reload} />}
        {tab === 'services' && <ServicesSection detail={data} onSaved={saved} />}
        {tab === 'team' && <TeamSection detail={data} onSaved={reload} />}
      </div>
    </>
  );
}
