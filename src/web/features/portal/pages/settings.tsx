import { PortalPage } from '../../../shared/layout/AppShell';
import { PageHeader } from '../../../shared/layout/PageHeader';
import { AccountSettings } from '../../../shared/components/SettingsViews';

export default function PortalSettingsPage() {
  return <PortalPage title="Account" width="narrow"><PageHeader title="Account" /><AccountSettings /></PortalPage>;
}
