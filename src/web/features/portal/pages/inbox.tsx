import { PortalPage } from '../../../shared/layout/AppShell';
import { useSession } from '../../../shared/lib/session';
import { InboxView } from '../../../shared/components/InboxView';

export default function PortalInboxPage() {
  return <PortalPage title="Inbox" width="full"><PortalInbox /></PortalPage>;
}

function PortalInbox() {
  const { customer } = useSession();
  return (
    <div className="flex h-full flex-col">
      <div className="px-4 pb-3 pt-5 sm:px-6"><h1 className="t-title">Inbox</h1><p className="text-[13px] text-muted-foreground">Conversations with your leads. Replies go out from your connected mailbox.</p></div>
      <div className="min-h-0 flex-1"><InboxView customerId={customer?.id ?? null} portal /></div>
    </div>
  );
}
