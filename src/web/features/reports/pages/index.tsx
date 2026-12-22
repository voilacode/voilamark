import { AgencyPage } from '../../../shared/layout/AppShell';
import { useScope } from '../../../shared/layout/scope';
import { PageHeader } from '../../../shared/layout/PageHeader';
import { ReportsView } from '../../../shared/components/ReportsView';

export default function ReportsPage() {
  return <AgencyPage title="Reports"><Reports /></AgencyPage>;
}

function Reports() {
  const { customerId, customer } = useScope();
  return (
    <>
      <PageHeader title="Reports" description={customer ? `${customer.name} · measurable outcomes to review with the customer` : 'All customers you manage'} />
      <ReportsView customerId={customerId} />
    </>
  );
}
