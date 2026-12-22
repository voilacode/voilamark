/**
 * Creative jobs: content concepts, image variations, video scripts and video renders.
 * Each job re-reads its record and exits early if the work is already done, so retries and
 * duplicate deliveries never produce (or bill) the same output twice.
 */
import type { Job } from '@prisma/client';
import { db } from '../lib/core.js';
import { generateJson, generateImage, ASPECT_TO_SIZE } from '../lib/providers/openai.js';
import { geminiGenerateImage } from '../lib/providers/gemini.js';
import { ConceptsSchema, conceptsPrompt, brandContext, imagePrompt, VideoScriptSchema, videoPrompt } from '../lib/ai.js';
import { BudgetError } from '../lib/usage.js';
import { PermanentError } from '../lib/queue.js';
import { getSetting } from '../lib/settings.js';
import { saveAsset, readAsset } from '../lib/assets.js';
import { renderVideo, videoThumbnail } from '../lib/video.js';
import { env } from '../lib/env.js';
import { ProviderUnavailable } from '../lib/providers/openai.js';

const permanent = (e: any) => e instanceof BudgetError || e instanceof ProviderUnavailable;

async function failGeneration(id: string, e: any) {
  const d = await db();
  await d.aiGeneration.update({ where: { id }, data: { status: permanent(e) ? 'BLOCKED' : 'FAILED', error: String(e?.message || e).slice(0, 400) } });
  if (permanent(e)) throw new PermanentError(e.message);
  throw e;
}

export async function contentConcepts(job: Job) {
  const { generationId } = job.payload as { generationId: string };
  const d = await db();
  const gen = await d.aiGeneration.findUniqueOrThrow({ where: { id: generationId } });
  if (gen.status === 'SUCCEEDED') return;
  await d.aiGeneration.update({ where: { id: gen.id }, data: { status: 'RUNNING' } });
  try {
    const input = gen.input as any;
    const [c, b] = await Promise.all([d.customer.findUniqueOrThrow({ where: { id: gen.customerId } }), d.brandProfile.findUnique({ where: { customerId: gen.customerId } })]);
    const form = input.formId ? await d.enquiryForm.findUnique({ where: { id: input.formId } }) : null;
    const p = conceptsPrompt(brandContext(c, b), input.type, input.objective, { cta: input.cta, formUrl: form ? `${env.appBaseUrl}/f/${form.slug}` : null, count: input.count ?? 3 });
    const credits = (await getSetting('credits')).concepts;
    const { data, model } = await generateJson({ customerId: c.id, purpose: 'CONCEPTS', system: p.system, user: p.user, schema: ConceptsSchema, idempotencyKey: `concepts:${gen.id}`, credits, createdById: gen.createdById, refId: gen.id, maxOutputTokens: 4000 });
    await d.aiGeneration.update({ where: { id: gen.id }, data: { status: 'SUCCEEDED', output: data as any, model, error: null } });
  } catch (e) { await failGeneration(gen.id, e); }
}

export async function creativeImages(job: Job) {
  const { generationId } = job.payload as { generationId: string };
  const d = await db();
  const gen = await d.aiGeneration.findUniqueOrThrow({ where: { id: generationId } });
  if (gen.status === 'SUCCEEDED') return;
  await d.aiGeneration.update({ where: { id: gen.id }, data: { status: 'RUNNING' } });
  try {
    const input = gen.input as any;
    const b = await d.brandProfile.findUnique({ where: { customerId: gen.customerId } });
    const prompt = imagePrompt(input.direction, b?.visualStyles ?? [], input.aspect);
    const ref = input.referenceAssetId ? await d.asset.findUnique({ where: { id: input.referenceAssetId } }) : null;
    const reference = ref ? { buffer: await readAsset(ref.storageKey), mime: ref.mime } : null;
    const credits = (await getSetting('credits')).image;
    let made = 0; let lastErr: any = null;
    for (let i = 0; i < input.variations; i++) {
      const exists = await d.asset.findFirst({ where: { customerId: gen.customerId, kind: 'GENERATED_IMAGE', meta: { path: ['generationId'], equals: gen.id }, AND: { meta: { path: ['variation'], equals: i } } } });
      if (exists) { made++; continue; }
      try {
        const common = { customerId: gen.customerId, prompt, idempotencyKey: `image:${gen.id}:${i}`, reference, credits, createdById: gen.createdById, refId: gen.id };
        const img = input.provider === 'gemini'
          ? await geminiGenerateImage({ ...common, aspect: input.aspect })
          : await generateImage({ ...common, size: ASPECT_TO_SIZE[input.aspect], quality: input.quality });
        const meta = await (await import('sharp')).default(img.buffer).metadata();
        await saveAsset({ customerId: gen.customerId, kind: 'GENERATED_IMAGE', name: `AI image ${i + 1}.png`, buffer: img.buffer, mime: 'image/png', ext: 'png', width: meta.width, height: meta.height, source: 'AI', meta: { generationId: gen.id, variation: i, provider: input.provider ?? 'openai', model: img.model, prompt, aspect: input.aspect, quality: input.quality }, createdById: gen.createdById });
        made++;
      } catch (e: any) {
        if (e?.message === 'ALREADY_DONE') { made++; continue; }
        lastErr = e;
        if (permanent(e)) break;
      }
    }
    if (!made) throw lastErr ?? new Error('No image was produced');
    // A post without a picture gets the first new image straight away (it can be swapped any time).
    if (input.contentId) {
      const post = await d.contentItem.findFirst({ where: { id: input.contentId, customerId: gen.customerId } });
      const first = await d.asset.findFirst({ where: { customerId: gen.customerId, kind: 'GENERATED_IMAGE', meta: { path: ['generationId'], equals: gen.id } }, orderBy: { createdAt: 'asc' } });
      if (post && first && !post.mediaAssetIds.length && ['DRAFT', 'CHANGES_REQUESTED'].includes(post.status)) {
        await d.contentItem.update({ where: { id: post.id }, data: { mediaAssetIds: [first.id] } });
        await d.contentEvent.create({ data: { contentId: post.id, customerId: post.customerId, action: 'MEDIA_UPDATED', comment: 'AI image attached', actorId: gen.createdById } });
      }
    }
    await d.aiGeneration.update({ where: { id: gen.id }, data: { status: 'SUCCEEDED', output: { prompt, produced: made, requested: input.variations, partialError: lastErr ? String(lastErr.message).slice(0, 200) : null }, error: null } });
  } catch (e) { await failGeneration(gen.id, e); }
}

export async function videoScript(job: Job) {
  const { videoId, objective, seconds } = job.payload as { videoId: string; objective: string; seconds: number };
  const d = await db();
  const v = await d.videoProject.findUniqueOrThrow({ where: { id: videoId } });
  if (v.status !== 'SCRIPTING') return;
  try {
    const [c, b] = await Promise.all([d.customer.findUniqueOrThrow({ where: { id: v.customerId } }), d.brandProfile.findUnique({ where: { customerId: v.customerId } })]);
    const p = videoPrompt(brandContext(c, b), objective, seconds);
    const { data } = await generateJson({ customerId: v.customerId, purpose: 'VIDEO_SCRIPT', system: p.system, user: p.user, schema: VideoScriptSchema, idempotencyKey: `video-script:${v.id}`, credits: (await getSetting('credits')).concepts, createdById: v.createdById, refId: v.id });
    await d.videoProject.update({ where: { id: v.id }, data: { title: data.title, script: data.script, scenes: data.scenes.map((s) => ({ ...s, assetId: null })) as any, status: 'DRAFT' } });
  } catch (e: any) {
    await d.videoProject.update({ where: { id: v.id }, data: { status: 'FAILED', error: String(e?.message || e).slice(0, 300) } });
    if (permanent(e)) throw new PermanentError(e.message);
    throw e;
  }
}

export async function videoRender(job: Job) {
  const { videoId } = job.payload as { videoId: string };
  const d = await db();
  const v = await d.videoProject.findUniqueOrThrow({ where: { id: videoId } });
  if (!['QUEUED', 'RENDERING'].includes(v.status)) return;
  await d.videoProject.update({ where: { id: v.id }, data: { status: 'RENDERING' } });
  try {
    const brand = await d.brandProfile.findUnique({ where: { customerId: v.customerId } });
    const customer = await d.customer.findUniqueOrThrow({ where: { id: v.customerId } });
    const scenes = await Promise.all((v.scenes as any[]).map(async (s) => {
      const a = s.assetId ? await d.asset.findFirst({ where: { id: s.assetId, customerId: v.customerId } }) : null;
      return { image: a ? await readAsset(a.storageKey) : null, text: s.text, durationSec: s.durationSec };
    }));
    const logo = brand?.logoAssetId ? await d.asset.findUnique({ where: { id: brand.logoAssetId } }) : null;
    const mp4 = await renderVideo({
      aspect: v.aspect, scenes, subtitles: v.subtitles,
      outro: v.logoOutro ? { color: (brand?.colors as string[])?.[0] ?? '#141C2C', logo: logo ? await readAsset(logo.storageKey) : null, line: customer.website ? new URL(customer.website).hostname.replace(/^www\./, '') : customer.name } : null,
    });
    const asset = await saveAsset({ customerId: v.customerId, kind: 'VIDEO', name: `${v.title}.mp4`, buffer: mp4, mime: 'video/mp4', ext: 'mp4', source: 'RENDER', meta: { videoId: v.id }, createdById: v.createdById });
    const thumb = await videoThumbnail(mp4).catch(() => null);
    const thumbAsset = thumb ? await saveAsset({ customerId: v.customerId, kind: 'RENDER', name: `${v.title} poster.jpg`, buffer: thumb, mime: 'image/jpeg', ext: 'jpg', source: 'RENDER', meta: { videoId: v.id, poster: true } }) : null;
    await d.videoProject.update({ where: { id: v.id }, data: { status: 'READY', outputAssetId: asset.id, error: null } });
    const content = await d.contentItem.findFirst({ where: { videoId: v.id, status: { in: ['DRAFT', 'CHANGES_REQUESTED'] } } });
    if (content) await d.contentItem.update({ where: { id: content.id }, data: { mediaAssetIds: [asset.id, ...(thumbAsset ? [thumbAsset.id] : [])] } });
  } catch (e: any) {
    await d.videoProject.update({ where: { id: v.id }, data: { status: 'FAILED', error: String(e?.message || e).slice(0, 300) } });
    throw new PermanentError(e.message);
  }
}
