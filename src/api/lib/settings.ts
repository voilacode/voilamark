/**
 * Platform settings stored in app_settings. Paid providers start disabled with no budget:
 * a Super Admin must approve each one and set a monthly ceiling before any paid call is made.
 */
import { db } from './core.js';

export const DEFAULT_SETTINGS = {
  providers: {
    openai: { enabled: false, monthlyBudgetUsd: 0 },
    gemini: { enabled: false, monthlyBudgetUsd: 0 },
    serper: { enabled: false, monthlyBudgetUsd: 0 },
    pexels: { enabled: false, monthlyBudgetUsd: 0 },
    runway: { enabled: false, monthlyBudgetUsd: 0 },
  },
  /**
   * Model preferences. The server checks these against the live model list from the provider and
   * uses the first one that the account can actually access (see providers/openai.ts).
   */
  models: {
    text: ['gpt-5.5', 'gpt-5.4', 'gpt-5.2', 'gpt-5.1', 'gpt-5', 'gpt-4.1', 'gpt-4o'],
    image: ['gpt-image-2.6-sunburst', 'gpt-image-2.6-flare', 'gpt-image-2.5-sunburst', 'gpt-image-2.5-flare', 'gpt-image-2', 'gpt-image-1.5', 'gpt-image-1', 'gpt-image-1-mini'],
    geminiImage: ['gemini-2.5-flash-image', 'gemini-2.5-flash-image-preview', 'gemini-2.0-flash-preview-image-generation'],
  },
  /**
   * Price estimates used for budget reservations and cost accounting, in USD.
   * These are editable by the Super Admin and must be checked against the provider's current price list.
   */
  pricing: {
    text: { inputPerMTok: 2.5, outputPerMTok: 10 },
    image: { low: 0.02, medium: 0.07, high: 0.25 },
    serperPerQuery: 0.001,
    geminiImage: 0.04,
  },
  credits: { concepts: 1, image: 2, video: 5, search: 1, verify: 1, email: 0 },
};

export type Settings = typeof DEFAULT_SETTINGS;

export async function getSetting<K extends keyof Settings>(key: K): Promise<Settings[K]> {
  const d = await db();
  const row = await d.appSetting.findUnique({ where: { key } });
  const def = DEFAULT_SETTINGS[key];
  if (!row) return def;
  return (typeof def === 'object' && !Array.isArray(def) ? { ...def, ...(row.value as any) } : row.value) as Settings[K];
}

export async function setSetting<K extends keyof Settings>(key: K, value: Settings[K]) {
  const d = await db();
  await d.appSetting.upsert({ where: { key }, create: { key, value: value as any }, update: { value: value as any } });
}
