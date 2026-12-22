import { PortalPage } from '../../../shared/layout/AppShell';
import { PageHeader } from '../../../shared/layout/PageHeader';
import { useSession } from '../../../shared/lib/session';
import { ReportsView } from '../../../shared/components/ReportsView';

export default function PortalReportsPage() {
  return <PortalPage title="Reports"><PortalReports /></PortalPage>;
}

function PortalReports() {
  const { customer } = useSession();
  return <><PageHeader title="Reports" description="What your marketing produced: content, enquiries, outreach and deals." /><ReportsView customerId={customer?.id ?? null} portal /></>;
}
