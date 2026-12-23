/**
 * Sends a notification email through the agency mail server (Settings → Integrations, or
 * SYSTEM_SMTP_URL). When no mail server is
 * configured the in-app notification is the only channel and the job completes without pretending
 * an email was sent.
 */
import type { Job } from '@prisma/client';
import nodemailer from 'nodemailer';
import { db, log } from '../lib/core.js';
import { env } from '../lib/env.js';
import { mailServer } from '../lib/sender.js';

const logger = log('notify');

export async function notifyEmail(job: Job) {
  const p = job.payload as { userId: string; title: string; body: string; link: string };
  const server = await mailServer();
  if (!server) {
    logger.info('No mail server configured; in-app notification only', { jobId: job.id });
    return;
  }
  const d = await db();
  const user = await d.user.findUnique({ where: { id: p.userId } });
  if (!user || !user.isActive) return;
  const url = p.link ? `${env.appBaseUrl}${p.link}` : env.appBaseUrl;
  const transport = nodemailer.createTransport({ host: server.host, port: server.port, secure: server.secure, auth: { user: server.user, pass: server.password } });
  await transport.sendMail({
    from: env.systemMailFrom || { name: 'VoilaMark', address: server.defaultFrom || (server.user.includes('@') ? server.user : `no-reply@${server.host.replace(/^smtp\./, '')}`) },
    to: user.email,
    subject: p.title,
    text: `${p.body}\n\n${url}\n\nVoilaMark · Powered by Voilacode Technologies`,
  });
}
