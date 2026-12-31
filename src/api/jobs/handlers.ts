/**
 * Job type → handler. Feature handlers are registered here so the worker has one entry point.
 */
import type { Job } from '@prisma/client';
import { notifyEmail } from './notify.job.js';
import { brandAnalyze } from './brand.job.js';
import { inboxSync, inboxClassify } from './inbox.job.js';
import { retentionPurge } from './retention.job.js';
import { sendCampaignEmail, personalizeRecipient } from './campaign.job.js';
import { runDiscovery, verifyProspect } from './discovery.job.js';
import { findPeople } from './people.job.js';
import { summarizeEnquiry } from './enquiry.job.js';
import { publishContent, refreshMetrics } from './publish.job.js';
import { contentConcepts, creativeImages, videoScript, videoRender } from './creative.job.js';

export type Handler = (job: Job) => Promise<void>;

export const handlers: Record<string, Handler> = {
  'notify.email': notifyEmail,
  'brand.analyze': brandAnalyze,
  'content.concepts': contentConcepts,
  'creative.images': creativeImages,
  'video.script': videoScript,
  'video.render': videoRender,
  'content.publish': publishContent,
  'content.metrics': refreshMetrics,
  'enquiry.summarize': summarizeEnquiry,
  'discovery.run': runDiscovery,
  'prospect.verify': verifyProspect,
  'prospect.people': findPeople,
  'campaign.send': sendCampaignEmail,
  'campaign.personalize': personalizeRecipient,
  'inbox.sync': inboxSync,
  'inbox.classify': inboxClassify,
  'retention.purge': retentionPurge,
};
