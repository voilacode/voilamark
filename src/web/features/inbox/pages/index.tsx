import { AgencyPage } from '../../../shared/layout/AppShell';
import { useScope } from '../../../shared/layout/scope';
import { InboxView } from '../../../shared/components/InboxView';

export default function InboxPage() {
  return <AgencyPage title="Inbox" width="full"><Inbox /></AgencyPage>;
}

function Inbox() {
  const { customerId, customer } = useScope();
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-end justify-between px-4 pb-3 pt-5 sm:px-6"><div><h1 className="t-title">Inbox</h1><p className="text-[13px] text-muted-foreground">{customer ? `${customer.name} · replies from its mailbox` : 'Replies across all customers you manage'}</p></div></div>
      <div className="min-h-0 flex-1"><InboxView customerId={customerId} /></div>
    </div>
  );
}
