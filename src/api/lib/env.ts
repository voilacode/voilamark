/**
 * Typed configuration. Features never read process.env directly: everything comes through
 * appkit's configClass here (VOILA_* and other UPPER_SNAKE vars become dotted paths).
 */
import 'dotenv/config';
import { configClass } from '@voilajsx/appkit/config';

const config = configClass.get();

const str = (path: string, fallback = ''): string => {
  const v = config.get(path, fallback);
  return v === undefined || v === null ? fallback : String(v);
};

export const env = {
  get nodeEnv() { return str('app.environment', 'development'); },
  get isProd() { return this.nodeEnv === 'production'; },
  get isTest() { return this.nodeEnv === 'test'; },
  /** VM_API_PORT in local development; hosts such as Bloomneo pass PORT. */
  get port() { return Number(str('vm.api.port') || process.env.PORT || '3020'); },
  /** Run the job worker inside the API process (default in production, where only one process is started). */
  get embeddedWorker() { const v = str('vm.embedded.worker'); return v ? v === 'true' : this.isProd; },
  get appBaseUrl() { return str('app.base.url', 'http://localhost:5173').replace(/\/$/, ''); },
  get publicApiUrl() { return str('public.api.url', 'http://localhost:3000').replace(/\/$/, ''); },
  get hashSecret() { return str('vm.hash.secret'); },
  /** "mock" is honoured only outside production; tests always use mocks. */
  get providerMode(): 'live' | 'mock' {
    if (this.isTest) return 'mock';
    const m = str('vm.provider.mode', 'live');
    return m === 'mock' && !this.isProd ? 'mock' : 'live';
  },
  get openaiKey() { return str('openai.api.key'); },
  get geminiKey() { return str('gemini.api.key'); },
  get serperKey() { return str('serper.api.key'); },
  get linkedinClientId() { return str('linkedin.client.id'); },
  get linkedinClientSecret() { return str('linkedin.client.secret'); },
  get linkedinRedirectUri() { return str('linkedin.redirect.uri', 'http://localhost:3000/api/connections/linkedin/callback'); },
  get metaAppId() { return str('meta.app.id'); },
  get metaAppSecret() { return str('meta.app.secret'); },
  /** Graph API version; Meta supports each version for about two years. */
  get metaApiVersion() { return str('meta.api.version', 'v23.0'); },
  /** Facebook Login for Business configuration ID (optional): when set, it decides the permissions. */
  get metaConfigId() { return str('meta.config.id'); },
  get metaRedirectUri() { return str('meta.redirect.uri', `${this.appBaseUrl}/api/connections/meta/callback`); },
  get systemSmtpUrl() { return str('system.smtp.url'); },
  get systemMailFrom() { return str('system.mail.from'); },
  get pexelsKey() { return str('pexels.api.key'); },
  get runwayKey() { return str('runway.api.key'); },
  /** Requests per IP per 15 minutes on /api (raise in local development, where every request comes from 127.0.0.1). */
  get apiRateLimit() { return Number(str('vm.api.rate.limit', '600')) || 600; },
  get ffmpegPath() { return str('ffmpeg.path', 'ffmpeg'); },
};

export function assertStartupConfig() {
  const missing: string[] = [];
  if (!process.env.DATABASE_URL) missing.push('DATABASE_URL');
  if (!process.env.VOILA_AUTH_SECRET || process.env.VOILA_AUTH_SECRET.length < 32) missing.push('VOILA_AUTH_SECRET (32+ chars)');
  if (!process.env.VOILA_SECURITY_ENCRYPTION_KEY || !/^[0-9a-f]{64}$/i.test(process.env.VOILA_SECURITY_ENCRYPTION_KEY)) missing.push('VOILA_SECURITY_ENCRYPTION_KEY (64 hex)');
  if (!env.hashSecret || env.hashSecret.length < 32) missing.push('VM_HASH_SECRET (32+ chars)');
  if (missing.length) throw new Error(`Missing or invalid configuration: ${missing.join(', ')}`);
}
