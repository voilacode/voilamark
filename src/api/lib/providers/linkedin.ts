/**
 * Official LinkedIn API adapter (OAuth 2.0 authorization code flow + Posts, Images, Videos APIs).
 *
 * Scopes: openid profile email w_member_social publish to the member's own profile. Company pages
 * additionally need the Community Management API product (w_organization_social, r_organization_admin);
 * we request them only when LINKEDIN_ORG_SCOPES=true and record what LinkedIn actually granted.
 *
 * This connection is for publishing only. It is never used for discovery or scraping.
 */
import { env } from '../env.js';
import { configClass } from '@voilajsx/appkit/config';

const cfg = configClass.get();
const AUTH = 'https://www.linkedin.com/oauth/v2';
const API = 'https://api.linkedin.com';

/** LinkedIn versions are monthly (YYYYMM) and supported for about a year; default to two months ago. */
export function apiVersion() {
  const v = String(cfg.get('linkedin.api.version', '') || '');
  if (/^\d{6}$/.test(v)) return v;
  const d = new Date(); d.setUTCMonth(d.getUTCMonth() - 2);
  return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export const orgScopesEnabled = () => String(cfg.get('linkedin.org.scopes', 'false')) === 'true';
export const linkedinConfigured = () => !!env.linkedinClientId && !!env.linkedinClientSecret;

export function scopes() {
  const s = ['openid', 'profile', 'email', 'w_member_social'];
  if (orgScopesEnabled()) s.push('w_organization_social', 'r_organization_admin');
  return s;
}

export function authorizeUrl(state: string) {
  const p = new URLSearchParams({ response_type: 'code', client_id: env.linkedinClientId, redirect_uri: env.linkedinRedirectUri, state, scope: scopes().join(' ') });
  return `${AUTH}/authorization?${p}`;
}

export class LinkedInError extends Error {
  constructor(message: string, public status: number, public retryable: boolean, public uncertain = false) { super(message); }
}

export interface TokenSet { accessToken: string; refreshToken?: string; expiresAt: Date; scopes: string[] }

/* ---------- Mock (tests only) ---------- */
export const linkedinMock = {
  posts: [] as Array<{ author: string; commentary: string; media?: string; id: string }>,
  failNext: null as null | { status: number; message: string } | 'timeout',
  reset() { this.posts = []; this.failNext = null; },
};
const mock = () => env.providerMode === 'mock';

export async function exchangeCode(code: string): Promise<TokenSet> {
  if (mock()) return { accessToken: `mock-token-${code}`, expiresAt: new Date(Date.now() + 60 * 86400_000), scopes: scopes() };
  const res = await fetch(`${AUTH}/accessToken`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: env.linkedinRedirectUri, client_id: env.linkedinClientId, client_secret: env.linkedinClientSecret }),
  });
  const j: any = await res.json().catch(() => ({}));
  if (!res.ok || !j.access_token) throw new LinkedInError(j.error_description || 'LinkedIn did not issue an access token', res.status, false);
  return { accessToken: j.access_token, refreshToken: j.refresh_token, expiresAt: new Date(Date.now() + Number(j.expires_in || 0) * 1000), scopes: String(j.scope || '').split(/[ ,]+/).filter(Boolean) };
}

export async function refreshToken(refresh: string): Promise<TokenSet> {
  if (mock()) return { accessToken: 'mock-refreshed', expiresAt: new Date(Date.now() + 60 * 86400_000), scopes: scopes() };
  const res = await fetch(`${AUTH}/accessToken`, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refresh, client_id: env.linkedinClientId, client_secret: env.linkedinClientSecret }),
  });
  const j: any = await res.json().catch(() => ({}));
  if (!res.ok || !j.access_token) throw new LinkedInError('LinkedIn refused to refresh the connection', res.status, false);
  return { accessToken: j.access_token, refreshToken: j.refresh_token || refresh, expiresAt: new Date(Date.now() + Number(j.expires_in || 0) * 1000), scopes: String(j.scope || '').split(/[ ,]+/).filter(Boolean) };
}

async function call(token: string, path: string, init: RequestInit & { raw?: boolean } = {}) {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, 'LinkedIn-Version': apiVersion(), 'X-Restli-Protocol-Version': '2.0.0', ...(init.body && !(init.body instanceof Uint8Array) ? { 'Content-Type': 'application/json' } : {}), ...(init.headers || {}) },
    signal: AbortSignal.timeout(30_000),
  });
  return res;
}

export async function profile(token: string): Promise<{ personUrn: string; name: string; email?: string; picture?: string }> {
  if (mock()) return { personUrn: 'urn:li:person:mock123', name: 'Mock Member', email: 'member@example.com' };
  const res = await fetch(`${API}/v2/userinfo`, { headers: { Authorization: `Bearer ${token}` } });
  const j: any = await res.json().catch(() => ({}));
  if (!res.ok || !j.sub) throw new LinkedInError('Could not read the LinkedIn profile', res.status, false);
  return { personUrn: `urn:li:person:${j.sub}`, name: j.name, email: j.email, picture: j.picture };
}

/** Organizations the member administers. Requires r_organization_admin; returns [] when not granted. */
export async function adminOrganizations(token: string, granted: string[]): Promise<Array<{ urn: string; name: string }>> {
  if (mock()) return orgScopesEnabled() ? [{ urn: 'urn:li:organization:999', name: 'Mock Company Page' }] : [];
  if (!granted.includes('r_organization_admin')) return [];
  const res = await call(token, '/rest/organizationAcls?q=roleAssignee&role=ADMINISTRATOR&state=APPROVED');
  if (!res.ok) return [];
  const j: any = await res.json();
  const urns: string[] = (j.elements || []).map((e: any) => e.organization).filter(Boolean);
  const out: Array<{ urn: string; name: string }> = [];
  for (const urn of urns.slice(0, 20)) {
    const id = urn.split(':').pop();
    const r = await call(token, `/rest/organizations/${id}`);
    const o: any = r.ok ? await r.json() : {};
    out.push({ urn, name: o.localizedName || urn });
  }
  return out;
}

/** LinkedIn "little text" format: reserved characters must be escaped; hashtags use the hashtag template. */
export function toCommentary(caption: string, hashtags: string[]) {
  const esc = (s: string) => s.replace(/[\\|{}@[\]()<>#*_~]/g, (c) => `\\${c}`);
  const tags = hashtags.filter(Boolean).map((t) => `{hashtag|\\#|${t.replace(/[^\p{L}\p{N}_]/gu, '')}}`).join(' ');
  return (esc(caption.trim()) + (tags ? `\n\n${tags}` : '')).slice(0, 3000);
}

function classify(status: number, body: string, stage: string): LinkedInError {
  if (status === 401) return new LinkedInError('LinkedIn rejected the access token. Reconnect the account.', 401, false);
  if (status === 403) return new LinkedInError(`LinkedIn refused ${stage} (missing permission for this author).`, 403, false);
  if (status === 422 || status === 400) return new LinkedInError(`LinkedIn rejected the ${stage}: ${body.slice(0, 200)}`, status, false);
  if (status === 429) return new LinkedInError('LinkedIn rate limit reached; will retry.', 429, true);
  return new LinkedInError(`LinkedIn error ${status} during ${stage}`, status, status >= 500);
}

export async function uploadImage(token: string, owner: string, png: Buffer): Promise<string> {
  if (mock()) return `urn:li:image:mock-${png.length}`;
  const init = await call(token, '/rest/images?action=initializeUpload', { method: 'POST', body: JSON.stringify({ initializeUploadRequest: { owner } }) });
  if (!init.ok) throw classify(init.status, await init.text(), 'image upload');
  const j: any = await init.json();
  const { uploadUrl, image } = j.value || {};
  const put = await fetch(uploadUrl, { method: 'PUT', headers: { Authorization: `Bearer ${token}` }, body: new Uint8Array(png), signal: AbortSignal.timeout(60_000) });
  if (!put.ok) throw classify(put.status, await put.text(), 'image upload');
  return image;
}

export async function uploadVideo(token: string, owner: string, mp4: Buffer): Promise<string> {
  if (mock()) return `urn:li:video:mock-${mp4.length}`;
  const init = await call(token, '/rest/videos?action=initializeUpload', { method: 'POST', body: JSON.stringify({ initializeUploadRequest: { owner, fileSizeBytes: mp4.length, uploadCaptions: false, uploadThumbnail: false } }) });
  if (!init.ok) throw classify(init.status, await init.text(), 'video upload');
  const v: any = ((await init.json()) as any).value;
  const etags: string[] = [];
  for (const ins of v.uploadInstructions || []) {
    const part = mp4.subarray(ins.firstByte, ins.lastByte + 1);
    const r = await fetch(ins.uploadUrl, { method: 'PUT', body: new Uint8Array(part), signal: AbortSignal.timeout(120_000) });
    if (!r.ok) throw classify(r.status, await r.text(), 'video upload');
    etags.push(r.headers.get('etag') || '');
  }
  const fin = await call(token, '/rest/videos?action=finalizeUpload', { method: 'POST', body: JSON.stringify({ finalizeUploadRequest: { video: v.video, uploadToken: v.uploadToken || '', uploadedPartIds: etags } }) });
  if (!fin.ok) throw classify(fin.status, await fin.text(), 'video upload');
  return v.video;
}

/**
 * Creates the post. A network failure after the request was sent is reported as `uncertain`:
 * LinkedIn may have created the post, so the caller must not retry automatically.
 */
export async function createPost(token: string, p: { author: string; commentary: string; media?: { id: string; title?: string; altText?: string } | null; multiImage?: string[] }): Promise<{ id: string; url: string }> {
  if (mock()) {
    const f = linkedinMock.failNext; linkedinMock.failNext = null;
    if (f === 'timeout') throw new LinkedInError('No response from LinkedIn', 0, false, true);
    if (f) throw classify(f.status, f.message, 'post');
    const id = `urn:li:share:${7400000000000000000n + BigInt(linkedinMock.posts.length + 1)}`;
    linkedinMock.posts.push({ author: p.author, commentary: p.commentary, media: p.media?.id, id });
    return { id, url: `https://www.linkedin.com/feed/update/${id}/` };
  }
  const body: any = {
    author: p.author, commentary: p.commentary, visibility: 'PUBLIC',
    distribution: { feedDistribution: 'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: [] },
    lifecycleState: 'PUBLISHED', isReshareDisabledByAuthor: false,
  };
  if (p.multiImage?.length) body.content = { multiImage: { images: p.multiImage.map((id) => ({ id })) } };
  else if (p.media) body.content = { media: { id: p.media.id, ...(p.media.title ? { title: p.media.title } : {}), ...(p.media.altText ? { altText: p.media.altText } : {}) } };
  let res: Response;
  try {
    res = await call(token, '/rest/posts', { method: 'POST', body: JSON.stringify(body) });
  } catch (e: any) {
    throw new LinkedInError(`No response from LinkedIn (${e?.name || 'network error'})`, 0, false, true);
  }
  if (res.status === 201) {
    const id = res.headers.get('x-restli-id') || res.headers.get('x-linkedin-id') || '';
    if (!id) throw new LinkedInError('LinkedIn accepted the post but returned no id', 201, false, true);
    return { id, url: `https://www.linkedin.com/feed/update/${id}/` };
  }
  const text = await res.text();
  const err = classify(res.status, text, 'post');
  if (res.status >= 500 || res.status === 504) err.uncertain = true; // server may have created it
  throw err;
}

/** Likes and comments for a post (needs r_organization_social for organization posts). Null when not readable. */
export async function postMetrics(token: string, postUrn: string): Promise<{ likes: number; comments: number } | null> {
  if (mock()) return { likes: 0, comments: 0 };
  const res = await call(token, `/rest/socialActions/${encodeURIComponent(postUrn)}`);
  if (!res.ok) return null;
  const j: any = await res.json();
  return { likes: j.likesSummary?.totalLikes ?? 0, comments: j.commentsSummary?.aggregatedTotalComments ?? j.commentsSummary?.totalFirstLevelComments ?? 0 };
}
