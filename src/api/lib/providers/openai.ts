/**
 * OpenAI adapter (server-side only).
 *
 *  - Model choice is verified, not assumed: the live model list is fetched from the account and the
 *    first preferred model that exists is used (cached for an hour). Admin → Integrations shows it.
 *  - Every call goes through the usage ledger: reservation before, measured cost after (from this
 *    call's own usage numbers), so parallel calls never double-count.
 *  - In test mode a deterministic mock answers instead; it never runs in production.
 */
import OpenAI from 'openai';
import sharp from 'sharp';
import type { ZodTypeAny, z } from 'zod';
import { env } from '../env.js';
import { getSetting } from '../settings.js';
import { metered, recordCall, type UsageKind } from '../usage.js';
import { mockJson, mockImage } from './openai.mock.js';

export class ProviderUnavailable extends Error {
  constructor(message: string) { super(message); this.name = 'ProviderUnavailable'; }
}

/** An empty OpenAI balance will not fix itself on a retry, so it is reported like any other unavailable provider. */
export function asUnavailable(e: any): never {
  if (e?.status === 429 && (/insufficient_quota|billing/.test(String(e.code ?? e.type ?? '')) || /no credits|exceeded your current quota|billing/i.test(String(e.message)))) {
    throw new ProviderUnavailable('OpenAI has no credits left. Add credits on the OpenAI billing page.');
  }
  throw e;
}

let client: OpenAI | null = null;
function openai() {
  if (!env.openaiKey) throw new ProviderUnavailable('OpenAI is not configured (OPENAI_API_KEY is missing).');
  if (!client) client = new OpenAI({ apiKey: env.openaiKey, timeout: 120_000, maxRetries: 1 });
  return client;
}

let modelCache: { at: number; ids: string[] } | null = null;
export async function availableModels(force = false): Promise<string[]> {
  if (env.providerMode === 'mock') return ['mock-text', 'mock-image'];
  if (!force && modelCache && Date.now() - modelCache.at < 3600_000) return modelCache.ids;
  const list = await openai().models.list();
  const ids: string[] = [];
  for await (const m of list) ids.push(m.id);
  modelCache = { at: Date.now(), ids: ids.sort() };
  return modelCache.ids;
}

export async function pickModel(kind: 'text' | 'image'): Promise<string> {
  if (env.providerMode === 'mock') return kind === 'text' ? 'mock-text' : 'mock-image';
  const prefs = (await getSetting('models'))[kind];
  const ids = new Set(await availableModels());
  let found = prefs.find((p) => ids.has(p));
  if (!found && kind === 'image') {
    // Safety net: the newest undated gpt-image model this account has, when the preference list is out of date.
    found = [...ids].filter((m) => /^gpt-image-[\d.]+(-[a-z]+)?$/.test(m)).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))[0];
  }
  if (!found) throw new ProviderUnavailable(`None of the preferred ${kind} models (${prefs.join(', ')}) is available to this OpenAI account.`);
  return found;
}

export interface JsonCall<S extends ZodTypeAny> {
  customerId: string;
  purpose: string; // short label stored in the ledger, e.g. CONCEPTS
  system: string;
  user: string;
  schema: S;
  idempotencyKey: string;
  credits?: number;
  createdById?: string | null;
  refType?: string; refId?: string;
  maxOutputTokens?: number;
}

/** Structured JSON generation, validated against a zod schema (one repair attempt). */
export async function generateJson<S extends ZodTypeAny>(c: JsonCall<S>): Promise<{ data: z.infer<S>; model: string }> {
  const pricing = (await getSetting('pricing')).text;
  const model = await pickModel('text');
  const maxOut = c.maxOutputTokens ?? 2500;
  const estIn = Math.ceil((c.system.length + c.user.length) / 3.5);
  const est = Math.round(((estIn * pricing.inputPerMTok + maxOut * pricing.outputPerMTok) / 1e6) * 1e6 * 2);
  return metered({ customerId: c.customerId, kind: 'AI_TEXT' as UsageKind, provider: 'openai', model, estMicroUsd: est, credits: c.credits ?? 0, idempotencyKey: c.idempotencyKey, refType: c.refType ?? c.purpose, refId: c.refId, createdById: c.createdById }, async (ledgerId) => {
    if (env.providerMode === 'mock') {
      const data = c.schema.parse(mockJson(c.purpose, c.user));
      await recordCall(ledgerId, { costMicroUsd: 0, inputTokens: estIn, outputTokens: 200, model });
      return { data, model };
    }
    let lastErr = '';
    for (let attempt = 0; attempt < 2; attempt++) {
      const res = await openai().chat.completions.create({
        model,
        response_format: { type: 'json_object' },
        max_completion_tokens: maxOut,
        messages: [
          { role: 'system', content: `${c.system}\nRespond with a single JSON object only.${attempt ? `\nYour previous answer was invalid: ${lastErr}. Fix it.` : ''}` },
          { role: 'user', content: c.user },
        ],
      } as any).catch(asUnavailable);
      const u = res.usage;
      const cost = u ? ((u.prompt_tokens * pricing.inputPerMTok + u.completion_tokens * pricing.outputPerMTok) / 1e6) * 1e6 : 0;
      await recordCall(ledgerId, { costMicroUsd: cost, inputTokens: u?.prompt_tokens, outputTokens: u?.completion_tokens, model: res.model });
      const text = res.choices[0]?.message?.content || '';
      try {
        const parsed = c.schema.safeParse(JSON.parse(text));
        if (parsed.success) return { data: parsed.data, model: res.model };
        lastErr = parsed.error.issues.slice(0, 3).map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
      } catch {
        lastErr = 'not valid JSON';
      }
    }
    throw new Error(`The AI response did not match the expected format (${lastErr}).`);
  });
}

export type ImageSize = '1024x1024' | '1024x1536' | '1536x1024';
export const ASPECT_TO_SIZE: Record<string, ImageSize> = { '1:1': '1024x1024', '4:5': '1024x1536', '9:16': '1024x1536', '16:9': '1536x1024', '1.91:1': '1536x1024' };

/** One image per call so each variation is metered and retried independently. */
export async function generateImage(o: {
  customerId: string; prompt: string; size: ImageSize; quality: 'low' | 'medium' | 'high'; idempotencyKey: string;
  reference?: { buffer: Buffer; mime: string } | null; credits?: number; createdById?: string | null; refId?: string;
}): Promise<{ buffer: Buffer; model: string; revisedPrompt?: string }> {
  const pricing = (await getSetting('pricing')).image;
  const model = await pickModel('image');
  const est = Math.round(pricing[o.quality] * 1e6 * 1.5);
  return metered({ customerId: o.customerId, kind: 'AI_IMAGE', provider: 'openai', model, estMicroUsd: est, credits: o.credits ?? 0, idempotencyKey: o.idempotencyKey, refType: 'IMAGE', refId: o.refId, createdById: o.createdById }, async (ledgerId) => {
    if (env.providerMode === 'mock') {
      await recordCall(ledgerId, { costMicroUsd: 0, model });
      return { buffer: await mockImage(o.size, o.prompt), model };
    }
    const common: any = { model, prompt: o.prompt, size: o.size, quality: o.quality, n: 1 };
    const res = o.reference
      ? await openai().images.edit({ ...common, image: await OpenAI.toFile(o.reference.buffer, 'reference.png', { type: o.reference.mime }) }).catch(asUnavailable)
      : await openai().images.generate(common).catch(asUnavailable);
    await recordCall(ledgerId, { costMicroUsd: pricing[o.quality] * 1e6, model });
    const b64 = res.data?.[0]?.b64_json;
    if (!b64) throw new Error('The image provider returned no image.');
    const buffer = await sharp(Buffer.from(b64, 'base64')).png().toBuffer();
    return { buffer, model, revisedPrompt: (res.data?.[0] as any)?.revised_prompt };
  });
}

export async function openaiStatus() {
  const providers = await getSetting('providers');
  const out: any = { configured: !!env.openaiKey || env.providerMode === 'mock', approved: providers.openai.enabled, budgetUsd: providers.openai.monthlyBudgetUsd, mode: env.providerMode };
  if (!out.configured) return out;
  if (!out.approved && env.providerMode !== 'mock') return out; // no provider calls of any kind before approval
  try {
    out.textModel = await pickModel('text');
    out.imageModel = await pickModel('image');
  } catch (e: any) {
    out.error = e.message;
  }
  return out;
}
