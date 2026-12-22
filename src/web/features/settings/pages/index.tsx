import { useSearchParams } from 'react-router-dom';
import { AgencyPage } from '../../../shared/layout/AppShell';
import { PageHeader } from '../../../shared/layout/PageHeader';
import { useSession } from '../../../shared/lib/session';
import { Tabs } from '../../../shared/ui/core';
import { AccountSettings, TeamSettings, IntegrationSettings, UsageSettings, AuditSettings } from '../../../shared/components/SettingsViews';

export default function SettingsPage() {
  return <AgencyPage title="Settings" width="wide"><Settings /></AgencyPage>;
}

function Settings() {
  const { user } = useSession();
  const admin = user?.role === 'SUPER_ADMIN';
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') ?? 'account';
  const items = [{ value: 'account', label: 'Account' }, { value: 'team', label: 'Team' }, ...(admin ? [{ value: 'integrations', label: 'Integrations & AI' }, { value: 'usage', label: 'Usage & credits' }, { value: 'audit', label: 'Audit log & jobs' }] : [])];
  return (
    <>
      <PageHeader title="Settings" />
      <Tabs value={tab} onChange={(t) => setParams({ tab: t })} className="mb-5" items={items} />
      {tab === 'account' && <AccountSettings />}
      {tab === 'team' && <TeamSettings />}
      {admin && tab === 'integrations' && <IntegrationSettings />}
      {admin && tab === 'usage' && <UsageSettings />}
      {admin && tab === 'audit' && <AuditSettings />}
    </>
  );
}
