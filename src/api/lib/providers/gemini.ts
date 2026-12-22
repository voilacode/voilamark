/**
 * Google Gemini image adapter (server-side only), an alternative to OpenAI for post imagery.
 * Same rules as every paid provider: Super Admin approval plus a monthly budget before any call,
 * metered once per image, model verified against the account's live model list, and a mock that
 * runs only in test mode. Text and logos are never generated: they stay editable layers.
 */
import sharp from 'sharp';
import { env } from '../env.js';
import { getSetting } from '../settings.js';
import { metered, recordCall } from '../usage.js';
import { ProviderUnavailable } from './openai.js';
import { mockImage } from './openai.mock.js';

const API = 'https://generativelanguage.googleapis.com/v1beta';
const ASPECT: Record<string, string> = { '1:1': '1:1', '4:5': '4:5', '1.91:1': '16:9', '16:9': '16:9', '9:16': '9:16' };

let cache: { at: number; ids: string[] } | null = null;
async function models(): Promise<string[]> {
  if (env.providerMode === 'mock') return ['mock-gemini-image'];
  if (!env.geminiKey) throw new ProviderUnavailable('Gemini is not configured (GEMINI_API_KEY is missing).');
  if (cache && Date.now() - cache.at < 3600_000) return cache.ids;
  const res = await fetch(`${API}/models?pageSize=200`, { headers: { 'x-goog-api-key': env.geminiKey }, signal: AbortSignal.timeout(15_000) });
  if (res.status === 400 || res.status === 401 || res.status === 403) throw new ProviderUnavailable('Google rejected the Gemini API key.');
  if (!res.ok) throw new Error(`Gemini model list failed (HTTP ${res.status})`);
  const j: any = await res.json();
  cache = { at: Date.now(), ids: (j.models ?? []).map((m: any) => String(m.name).replace(/^models\//, '')) };
  return cache.ids;
}

export async function pickGeminiImageModel() {
  if (env.providerMode === 'mock') return 'mock-gemini-image';
  const prefs = (await getSetting('models')).geminiImage;
  const ids = new Set(await models());
  const found = prefs.find((p) => ids.has(p));
  if (!found) throw new ProviderUnavailable(`None of the preferred Gemini image models (${prefs.join(', ')}) is available to this key.`);
  return found;
}

export async function geminiGenerateImage(o: {
  customerId: string; prompt: string; aspect: string; idempotencyKey: string;
  reference?: { buffer: Buffer; mime: string } | null; credits?: number; createdById?: string | null; refId?: string;
}): Promise<{ buffer: Buffer; model: string }> {
  const price = (await getSetting('pricing')).geminiImage;
  const model = await pickGeminiImageModel();
  return metered({ customerId: o.customerId, kind: 'AI_IMAGE', provider: 'gemini', model, estMicroUsd: Math.round(price * 1e6 * 1.5), credits: o.credits ?? 0, idempotencyKey: o.idempotencyKey, refType: 'IMAGE', refId: o.refId, createdById: o.createdById }, async (ledgerId) => {
    if (env.providerMode === 'mock') {
      await recordCall(ledgerId, { costMicroUsd: 0, model });
      return { buffer: await mockImage(o.aspect === '9:16' || o.aspect === '4:5' ? '1024x1536' : o.aspect === '1:1' ? '1024x1024' : '1536x1024', o.prompt), model };
    }
    const parts: any[] = [{ text: o.prompt }];
    if (o.reference) parts.push({ inlineData: { mimeType: o.reference.mime, data: o.reference.buffer.toString('base64') } });
    const res = await fetch(`${API}/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'x-goog-api-key': env.geminiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: ASPECT[o.aspect] ?? '1:1' } } }),
      signal: AbortSignal.timeout(120_000),
    });
    const j: any = await res.json().catch(() => ({}));
    const usage = j.usageMetadata;
    await recordCall(ledgerId, { costMicroUsd: res.ok ? price * 1e6 : 0, inputTokens: usage?.promptTokenCount, outputTokens: usage?.candidatesTokenCount, model });
    const reason = String(j.error?.message ?? '').replace(/\s+/g, ' ').slice(0, 300);
    if (res.status === 400 || res.status === 401 || res.status === 403) throw new ProviderUnavailable(`Gemini refused the request: ${reason || res.status}`);
    if (res.status === 429) {
      // Zero quota (typically: no billing on the Google project) will never succeed on retry.
      if (/limit: 0|billing|free[_ ]tier|exceeded your current quota/i.test(reason)) throw new ProviderUnavailable(`Gemini quota is not available for this key: ${reason || 'quota exceeded'}. Image models need billing enabled on the Google Cloud project.`);
      throw new Error(`Gemini rate limit reached, will retry: ${reason || 'HTTP 429'}`);
    }
    if (!res.ok) throw new Error(`Gemini returned HTTP ${res.status}${reason ? `: ${reason}` : ''}`);
    const img = (j.candidates?.[0]?.content?.parts ?? []).find((p: any) => p.inlineData?.data);
    if (!img) throw new Error(j.candidates?.[0]?.finishReason === 'SAFETY' ? 'Gemini blocked this prompt for safety reasons.' : 'Gemini returned no image.');
    return { buffer: await sharp(Buffer.from(img.inlineData.data, 'base64')).png().toBuffer(), model };
  });
}

export async function geminiStatus() {
  const p = (await getSetting('providers')).gemini;
  const out: any = { configured: !!env.geminiKey || env.providerMode === 'mock', approved: p.enabled, budgetUsd: p.monthlyBudgetUsd };
  if (!out.configured || (!out.approved && env.providerMode !== 'mock')) return out; // no provider calls before approval
  try { out.imageModel = await pickGeminiImageModel(); } catch (e: any) { out.error = e.message; }
  return out;
}
