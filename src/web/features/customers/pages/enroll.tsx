import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Check, ArrowLeft } from 'lucide-react';
import { AgencyPage } from '../../../shared/layout/AppShell';
import { useScope } from '../../../shared/layout/scope';
import { useApi } from '../../../shared/lib/useApi';
import { api } from '../../../shared/lib/api';
import { Button, cx } from '../../../shared/ui/core';
import { useToast } from '../../../shared/ui/toast';
import { PageSkeleton } from '../../../shared/ui/skeleton';
import { BusinessSection, BrandSection, AudienceSection, ConnectionsSection, ServicesSection, TeamSection, AnalysisPanel, type CustomerDetail } from '../components/sections';

const STEPS = [
  { n: 1, title: 'Business details', sub: 'Company, website, offer' },
  { n: 2, title: 'Brand setup', sub: 'Logo, colours, tone' },
  { n: 3, title: 'Target customers', sub: 'Who they sell to' },
  { n: 4, title: 'Connect accounts', sub: 'LinkedIn, SMTP, IMAP' },
  { n: 5, title: 'Activate services', sub: 'Services, limits, team' },
];

export default function EnrollPage() {
  return <AgencyPage title="Enroll customer" width="wide"><Enroll /></AgencyPage>;
}

function Enroll() {
  const [params, setParams] = useSearchParams();
  const id = params.get('id');
  const { data: meta } = useApi<{ industries: string[] }>('/customers/meta');
  const { data, reload, loading } = useApi<CustomerDetail>(id ? `/customers/${id}` : null);
  const { reload: reloadScope } = useScope();
  const navigate = useNavigate();
  const toast = useToast();
  const [step, setStep] = useState(1);

  useEffect(() => { if (data?.customer) setStep(Math.min(Math.max(data.customer.onboardingStep, 1), 5)); }, [data?.customer?.id]); // eslint-disable-line

  const advance = async (to: number) => {
    if (id) await api.patch(`/customers/${id}`, { onboardingStep: Math.max(to, data?.customer?.onboardingStep ?? 1) });
    await reload();
    setStep(to);
    document.getElementById('main')?.scrollTo({ top: 0 });
  };
  const activate = async () => {
    await api.post(`/customers/${id}/activate`);
    reloadScope();
    toast.success(`${data?.customer.name} is active`, 'The workspace is ready for content and leads.');
    navigate(`/customers/${id}`);
  };

  if (id && loading && !data) return <PageSkeleton />;

  return (
    <div className="grid gap-8 lg:grid-cols-[232px_minmax(0,1fr)]">
      <aside className="min-w-0 lg:sticky lg:top-6 lg:self-start">
        <button onClick={() => navigate('/customers')} className="mb-4 inline-flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground hover:text-foreground"><ArrowLeft className="size-3.5" /> Customers</button>
        <h1 className="t-title">{data?.customer?.name ?? 'Enroll a customer'}</h1>
        <p className="mt-1 text-[13px] text-muted-foreground">Five short steps. Everything can be changed later.</p>
        <ol className="mt-6 flex gap-1 overflow-x-auto scrollbar-thin lg:flex-col lg:gap-0">
          {STEPS.map((s) => {
            const reachable = s.n === 1 || !!id;
            const done = (data?.customer?.onboardingStep ?? 1) > s.n || data?.customer?.status === 'ACTIVE';
            const active = step === s.n;
            return (
              <li key={s.n} className="relative lg:pb-5 lg:last:pb-0">
                {s.n < 5 && <span className="absolute left-[13px] top-7 hidden h-[calc(100%-20px)] w-px bg-border lg:block" aria-hidden />}
                <button disabled={!reachable} onClick={() => setStep(s.n)} className={cx('flex min-w-[150px] items-start gap-3 rounded-md px-1 py-0.5 text-left disabled:cursor-not-allowed disabled:opacity-50')}>
                  <span className={cx('relative z-10 flex size-[27px] shrink-0 items-center justify-center rounded-full border text-[12px] font-bold tabular', active ? 'border-primary bg-primary text-primary-foreground' : done ? 'border-success bg-success-soft text-success' : 'border-border-strong bg-card text-muted-foreground')}>
                    {done && !active ? <Check className="size-3.5" strokeWidth={3} /> : s.n}
                  </span>
                  <span><span className={cx('block text-[13.5px] font-semibold', !active && 'text-foreground/80')}>{s.title}</span><span className="block text-[12px] text-muted-foreground">{s.sub}</span></span>
                </button>
              </li>
            );
          })}
        </ol>
      </aside>

      <div className="flex min-w-0 flex-col gap-5">
        {step === 1 && (
          <>
            <BusinessSection key={data?.customer?.id ?? 'new'} detail={data} industries={meta?.industries ?? []} creating={!id} submitLabel="Save and continue"
              onSaved={(c) => { if (!id) { setParams({ id: c.id }); reloadScope(); setStep(2); } else advance(2); }} />
            {data && <AnalysisPanel detail={data} onApplied={reload} />}
          </>
        )}
        {step === 2 && data && <><BrandSection key={`b${data.brand?.updatedAt}`} detail={data} onSaved={() => advance(3)} submitLabel="Save and continue" /><AnalysisPanel detail={data} onApplied={reload} /></>}
        {step === 3 && data && <AudienceSection key={`a${data.brand?.updatedAt}`} detail={data} onSaved={() => advance(4)} submitLabel="Save and continue" />}
        {step === 4 && data && (
          <>
            <ConnectionsSection detail={data} onChanged={reload} />
            <div className="flex justify-end gap-2"><Button onClick={() => advance(5)}>Skip for now</Button><Button variant="primary" onClick={() => advance(5)}>Continue</Button></div>
          </>
        )}
        {step === 5 && data && (
          <>
            <ServicesSection detail={data} onSaved={reload} submitLabel="Save services" />
            <TeamSection detail={data} onSaved={reload} />
            <div className="surface flex flex-wrap items-center justify-between gap-3 px-5 py-4">
              <div><p className="t-section">Activate the workspace</p><p className="text-[13px] text-muted-foreground">{data.customer.team?.length ? 'The assigned team can start creating content and capturing leads.' : 'Assign at least one employee before activating.'}</p></div>
              <Button variant="primary" disabled={!data.customer.team?.length || data.customer.status === 'ACTIVE'} onClick={activate}>{data.customer.status === 'ACTIVE' ? 'Active' : 'Activate customer'}</Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
