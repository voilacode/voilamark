/**
 * Data retention (daily). Applies each customer's retention settings and clears expired security data.
 *  - Raw discovery results older than retainDiscoveryDays are deleted; rejected prospects too.
 *  - Enquiry answers older than retainEnquiryDays are cleared (the anonymous count stays for reports).
 *  - Expired sessions, OAuth states and reset tokens are removed; old notifications are pruned.
 */
import type { Job } from '@prisma/client';
import { db, audit } from '../lib/core.js';

const DAY = 86400_000;

export async function retentionPurge(_job: Job) {
  const d = await db();
  const customers = await d.customer.findMany({ select: { id: true, retainDiscoveryDays: true, retainEnquiryDays: true } });
  let results = 0; let rejected = 0; let enquiries = 0;
  for (const c of customers) {
    const disc = new Date(Date.now() - c.retainDiscoveryDays * DAY);
    results += (await d.discoveryResult.deleteMany({ where: { customerId: c.id, createdAt: { lt: disc } } })).count;
    rejected += (await d.prospect.deleteMany({ where: { customerId: c.id, status: 'REJECTED', updatedAt: { lt: disc } } })).count;
    const enq = new Date(Date.now() - c.retainEnquiryDays * DAY);
    enquiries += (await d.enquiry.updateMany({ where: { customerId: c.id, createdAt: { lt: enq }, NOT: { data: { equals: {} } } }, data: { data: {}, ipHash: null, userAgent: null } })).count;
  }
  const now = new Date();
  const sessions = (await d.session.deleteMany({ where: { OR: [{ expiresAt: { lt: new Date(now.getTime() - 7 * DAY) } }, { revokedAt: { lt: new Date(now.getTime() - 7 * DAY) } }] } })).count;
  await d.oAuthState.deleteMany({ where: { expiresAt: { lt: now } } });
  await d.passwordResetToken.deleteMany({ where: { expiresAt: { lt: new Date(now.getTime() - DAY) } } });
  await d.notification.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - 180 * DAY) } } });
  await d.job.deleteMany({ where: { status: { in: ['SUCCEEDED', 'CANCELLED'] }, finishedAt: { lt: new Date(now.getTime() - 30 * DAY) } } });
  await audit(null, 'system.retention_purge', { meta: { results, rejected, enquiries, sessions } });
}
