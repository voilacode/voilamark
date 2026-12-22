/** Human sentences for audit events shown in activity feeds. */
export function activityText(ev: { action: string; actor?: string | null; meta?: any }) {
  const who = ev.actor || 'VoilaMark';
  const m = ev.meta || {};
  switch (ev.action) {
    case 'customer.enrolled': return `${who} enrolled a new customer`;
    case 'content.submitted': return `${who} sent “${m.title ?? 'a post'}” for approval`;
    case 'content.approved': return `${who} approved “${m.title ?? 'a post'}”`;
    case 'content.published': return `“${m.title ?? 'A post'}” was published on LinkedIn`;
    case 'content.publish_failed': return `Publishing “${m.title ?? 'a post'}” failed`;
    case 'enquiry.received': return `New enquiry from ${m.name ?? 'a visitor'}${m.company ? ` (${m.company})` : ''}`;
    case 'campaign.approved': return `${who} approved the campaign “${m.name ?? ''}”`;
    case 'lead.stage_changed': return `${who} moved ${m.name ?? 'a lead'} to ${String(m.stage ?? '').replace(/_/g, ' ').toLowerCase()}`;
    case 'inbox.reply_received': return `${m.from ?? 'A prospect'} replied${m.classification ? ` · ${String(m.classification).replace(/_/g, ' ').toLowerCase()}` : ''}`;
    case 'discovery.completed': return `Lead Finder found ${m.newProspects ?? 0} new prospects`;
    default: return ev.action.replace(/[._]/g, ' ');
  }
}
