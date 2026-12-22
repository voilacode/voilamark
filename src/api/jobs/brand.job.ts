/**
 * Website analysis: fetch the customer's authorized website (robots.txt obeyed), then ask AI for a
 * draft business profile. The draft is stored separately (aiDraft) for an employee to review and
 * apply; nothing overwrites the confirmed profile automatically.
 */
import type { Job } from '@prisma/client';
import { db } from '../lib/core.js';
import { fetchPage, pickInformativeLinks, FetchBlocked } from '../lib/web-fetch.js';
import { generateJson } from '../lib/providers/openai.js';
import { ProfileSchema, profilePrompt } from '../lib/ai.js';
import { BudgetError } from '../lib/usage.js';
import { PermanentError } from '../lib/queue.js';
import { getSetting } from '../lib/settings.js';
import { env } from '../lib/env.js';

export async function brandAnalyze(job: Job) {
  const { generationId } = job.payload as { generationId: string };
  const d = await db();
  const gen = await d.aiGeneration.findUniqueOrThrow({ where: { id: generationId } });
  if (gen.status === 'SUCCEEDED') return;
  const customer = await d.customer.findUniqueOrThrow({ where: { id: gen.customerId } });
  await d.aiGeneration.update({ where: { id: gen.id }, data: { status: 'RUNNING' } });
  try {
    const pages: Array<{ url: string; title: string; description: string; text: string }> = [];
    if (env.providerMode === 'mock') {
      pages.push({ url: customer.website!, title: customer.name, description: '', text: 'Test mode page' });
    } else {
      const home = await fetchPage(customer.website!);
      pages.push(home);
      for (const link of pickInformativeLinks(home.links, 4)) {
        try { pages.push(await fetchPage(link)); } catch { /* skip pages robots.txt forbids or that fail */ }
      }
    }
    const credits = (await getSetting('credits')).concepts;
    const p = profilePrompt(customer.name, pages);
    const { data, model } = await generateJson({ customerId: customer.id, purpose: 'PROFILE', system: p.system, user: p.user, schema: ProfileSchema, idempotencyKey: `profile:${gen.id}`, credits, createdById: gen.createdById, refId: gen.id, maxOutputTokens: 3000 });
    const analyzedPages = pages.map((x) => ({ url: x.url, title: x.title, fetchedAt: new Date().toISOString() }));
    await d.$transaction([
      d.aiGeneration.update({ where: { id: gen.id }, data: { status: 'SUCCEEDED', output: data as any, model } }),
      d.brandProfile.update({ where: { customerId: customer.id }, data: { aiDraft: data as any, analyzedAt: new Date(), analyzedPages } }),
    ]);
  } catch (e: any) {
    const msg = e instanceof FetchBlocked || e instanceof BudgetError ? e.message : `Analysis failed: ${String(e?.message || e).slice(0, 300)}`;
    await d.aiGeneration.update({ where: { id: gen.id }, data: { status: e instanceof BudgetError ? 'BLOCKED' : 'FAILED', error: msg } });
    if (e instanceof FetchBlocked || e instanceof BudgetError) throw new PermanentError(msg);
    throw e;
  }
}
