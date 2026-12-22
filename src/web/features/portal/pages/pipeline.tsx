import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { PortalPage } from '../../../shared/layout/AppShell';
import { PageHeader } from '../../../shared/layout/PageHeader';
import { useSession } from '../../../shared/lib/session';
import { PipelineBoard, LeadDrawer } from '../../../shared/components/crm';

export default function PortalPipelinePage() {
  return <PortalPage title="Pipeline"><PortalPipeline /></PortalPage>;
}

function PortalPipeline() {
  const { customer } = useSession();
  const [params, setParams] = useSearchParams();
  const open = params.get('lead');
  const [n, setN] = useState(0);
  const set = (v: string | null) => { const p = new URLSearchParams(params); if (v) p.set('lead', v); else p.delete('lead'); setParams(p); };
  return (
    <>
      <PageHeader title="Pipeline" description="Drag a lead to move it. Qualifying asks you to confirm the requirement; closing as lost asks for a reason." />
      <PipelineBoard key={n} customerId={customer?.id ?? null} onOpen={set} />
      {open && <LeadDrawer id={open} portal onClose={() => set(null)} onChanged={() => setN((x) => x + 1)} />}
    </>
  );
}
