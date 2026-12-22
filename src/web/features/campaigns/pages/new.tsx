import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { AgencyPage, ChooseCustomer } from '../../../shared/layout/AppShell';
import { useScope } from '../../../shared/layout/scope';
import { PageHeader } from '../../../shared/layout/PageHeader';
import { api } from '../../../shared/lib/api';
import { useToast } from '../../../shared/ui/toast';

export default function NewCampaignPage() {
  return <AgencyPage title="New campaign" width="narrow"><NewCampaign /></AgencyPage>;
}

/** Step 1 of 5: choose the customer. The campaign draft is created as soon as one is chosen. */
function NewCampaign() {
  const { customer, loading } = useScope();
  const navigate = useNavigate();
  const toast = useToast();
  useEffect(() => {
    if (!customer) return;
    api.post('/campaigns', { customerId: customer.id, name: `${customer.name} outreach · ${new Date().toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })}` })
      .then((r) => navigate(`/campaigns/${r.campaign.id}?customer=${customer.id}&step=2`, { replace: true }))
      .catch((e) => { toast.error('Cannot create the campaign', e.message); navigate('/campaigns'); });
  }, [customer?.id]); // eslint-disable-line
  return <><PageHeader title="New campaign" description="Step 1 of 5 · Select the customer whose mailbox will send it." />{!loading && !customer && <ChooseCustomer purpose="Emails go out from this customer's connected mailbox, to prospects verified for this customer." />}</>;
}
