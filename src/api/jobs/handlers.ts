/**
 * Job type → handler. Feature handlers are registered here so the worker has one entry point.
 */
import type { Job } from '@prisma/client';
import { notifyEmail } from './notify.job.js';

export type Handler = (job: Job) => Promise<void>;

export const handlers: Record<string, Handler> = {
  'notify.email': notifyEmail,
};
