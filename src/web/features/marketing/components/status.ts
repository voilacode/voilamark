export const STATUS_UI: Record<string, { label: string; tone: 'neutral' | 'primary' | 'success' | 'warning' | 'error' | 'info' }> = {
  DRAFT: { label: 'Draft', tone: 'neutral' }, IN_REVIEW: { label: 'Awaiting approval', tone: 'warning' }, CHANGES_REQUESTED: { label: 'Changes requested', tone: 'error' },
  APPROVED: { label: 'Approved', tone: 'success' }, SCHEDULED: { label: 'Scheduled', tone: 'info' }, PUBLISHING: { label: 'Publishing', tone: 'info' },
  PUBLISHED: { label: 'Published', tone: 'success' }, FAILED: { label: 'Failed', tone: 'error' }, UNCERTAIN: { label: 'Check LinkedIn', tone: 'warning' }, ARCHIVED: { label: 'Archived', tone: 'neutral' },
};
