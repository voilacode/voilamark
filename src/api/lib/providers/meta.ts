/**
 * Meta (Facebook Pages and Instagram professional accounts) through the official Graph API.
 *
 *  - Sign-in: Facebook Login for Business. One login connects the Pages the person manages and the
 *    Instagram professional accounts linked to those Pages. Page tokens obtained from a long-lived
 *    user token do not expire unless the person changes their password or removes the app.
 *  - Facebook publishing: text → /{page}/feed, one image → /{page}/photos (binary upload),
 *    several images → unpublished photos + /{page}/feed with attached_media, video → /{page}/videos.
 *  - Instagram publishing: Meta fetches the media from a public HTTPS URL (it cannot receive an
 *    upload), so the app must be reachable from the internet. Container → (wait) → media_publish.
 *
 * No scraping or browser automation. Tests use the in-memory mock below.
 */
import { env } from '../env.js';

const GRAPH = () => `https://graph.facebook.com/${env.metaApiVersion}`;
const GRAPH_VIDEO = () => `https://graph-video.facebook.com/${env.metaApiVersion}`;

export const META_SCOPES = ['pages_show_list', 'pages_read_engagement', 'pages_manage_posts', 'business_management', 'instagram_basic', 'instagram_content_publish'];

export const metaConfigured = () => !!env.metaAppId && !!env.metaAppSecret;

export class MetaError extends Error {
  constructor(message: string, public status: number, public retryable: boolean, public uncertain = false) { super(message); }
}

export interface MetaPage { id: string; name: string; token: string; picture?: string | null; instagram?: { id: string; username: string; picture?: string | null } | null }

/* ---------- Mock (tests and VM_PROVIDER_MODE=mock only) ---------- */
export const metaMock = {
  posts: [] as Array<{ platform: 'FACEBOOK' | 'INSTAGRAM'; target: string; text: string; media: string[]; id: string }>,
  failNext: null as null | { status: number; message: string } | 'timeout',
  pages: [
    { id: '1010', name: 'Sunrise Clinic', token: 'page-token-1010', instagram: { id: '1789', username: 'sunrise.clinic' } },
    { id: '2020', name: 'Sunrise Diagnostics', token: 'page-token-2020', instagram: null },
  ] as MetaPage[],
  reset() { this.posts = []; this.failNext = null; },
};
const mock = () => env.providerMode === 'mock';

export function authorizeUrl(state: string) {
  const p = new URLSearchParams({ client_id: env.metaAppId || 'mock-app', redirect_uri: env.metaRedirectUri, state, response_type: 'code' });
  // Facebook Login for Business: a configuration (created in the Meta dashboard) carries the permissions.
  if (env.metaConfigId) { p.set('config_id', env.metaConfigId); p.set('override_default_response_type', 'true'); }
  else p.set('scope', META_SCOPES.join(','));
  return `https://www.facebook.com/${env.metaApiVersion}/dialog/oauth?${p}`;
}

async function graph(url: string, init: RequestInit = {}, stage = 'request'): Promise<any> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(init.method === 'POST' ? 120_000 : 30_000) });
  } catch (e: any) {
    throw new MetaError(`No answer from Meta during ${stage}: ${e.message}`, 0, true, true);
  }
  const j: any = await res.json().catch(() => ({}));
  if (res.ok && !j.error) return j;
  const e = j.error ?? {};
  const msg = e.error_user_msg || e.message || `HTTP ${res.status}`;
  // https://developers.facebook.com/docs/graph-api/guides/error-handling
  if (e.code === 190 || res.status === 401) throw new MetaError(`Meta rejected the access token. Reconnect Facebook. (${msg})`, 401, false);
  if ([4, 17, 32, 613].includes(e.code) || res.status === 429) throw new MetaError(`Meta rate limit reached; will retry. (${msg})`, 429, true);
  if (e.code === 10 || e.code === 200 || String(e.code).startsWith('2')) throw new MetaError(`Meta refused ${stage}: missing permission. (${msg})`, 403, false);
  if (e.is_transient || res.status >= 500) throw new MetaError(`Meta error during ${stage}: ${msg}`, res.status, true);
  throw new MetaError(`Meta rejected the ${stage}: ${msg}`, res.status || 400, false);
}

/** Code → long-lived user token → Pages (with their tokens) and linked Instagram accounts. */
export async function connect(code: string): Promise<{ userName: string; scopes: string[]; pages: MetaPage[] }> {
  if (mock()) return { userName: 'Test Person', scopes: META_SCOPES, pages: metaMock.pages };
  const short = await graph(`${GRAPH()}/oauth/access_token?${new URLSearchParams({ client_id: env.metaAppId, client_secret: env.metaAppSecret, redirect_uri: env.metaRedirectUri, code })}`, {}, 'sign-in');
  const long = await graph(`${GRAPH()}/oauth/access_token?${new URLSearchParams({ grant_type: 'fb_exchange_token', client_id: env.metaAppId, client_secret: env.metaAppSecret, fb_exchange_token: short.access_token })}`, {}, 'sign-in');
  const user = long.access_token as string;
  const me = await graph(`${GRAPH()}/me?fields=name&access_token=${encodeURIComponent(user)}`, {}, 'profile');
  const perms = await graph(`${GRAPH()}/me/permissions?access_token=${encodeURIComponent(user)}`, {}, 'permissions');
  const scopes = (perms.data ?? []).filter((p: any) => p.status === 'granted').map((p: any) => p.permission);
  const pages: MetaPage[] = [];
  let url: string | null = `${GRAPH()}/me/accounts?fields=id,name,access_token,picture{url},instagram_business_account{id,username,profile_picture_url}&limit=100&access_token=${encodeURIComponent(user)}`;
  while (url && pages.length < 500) {
    const r: any = await graph(url, {}, 'page list');
    for (const p of r.data ?? []) pages.push({ id: p.id, name: p.name, token: p.access_token, picture: p.picture?.data?.url ?? null, instagram: p.instagram_business_account ? { id: p.instagram_business_account.id, username: p.instagram_business_account.username, picture: p.instagram_business_account.profile_picture_url ?? null } : null });
    url = r.paging?.next ?? null;
  }
  return { userName: me.name ?? 'Facebook user', scopes, pages };
}

export interface MediaItem { kind: 'image' | 'video'; bytes: () => Promise<Buffer>; publicUrl: string; mime: string }

function takeMockFailure() {
  const f = metaMock.failNext; metaMock.failNext = null;
  if (f === 'timeout') throw new MetaError('No answer from Meta during publish: timeout', 0, true, true);
  if (f) throw new MetaError(`Meta rejected the post: ${f.message}`, f.status, f.status >= 500 || f.status === 429);
}

/**
 * Facebook Page post. `beforeSend` runs right before the request that makes the post visible,
 * so the caller can record SENDING first (a crash after it can never cause a second post).
 */
export async function publishFacebook(pageId: string, token: string, p: { text: string; link?: string | null; media: MediaItem[] }, beforeSend: () => Promise<void>): Promise<{ id: string; url: string }> {
  if (mock()) {
    await beforeSend(); takeMockFailure();
    const id = `${pageId}_${Date.now()}${Math.floor(Math.random() * 1000)}`;
    metaMock.posts.push({ platform: 'FACEBOOK', target: pageId, text: p.text, media: p.media.map((m) => m.kind), id });
    return { id, url: `https://www.facebook.com/${id}` };
  }
  const video = p.media.find((m) => m.kind === 'video');
  const images = p.media.filter((m) => m.kind === 'image').slice(0, 10);
  const form = (fields: Record<string, string>, file?: { buf: Buffer; mime: string; name: string }) => {
    const fd = new FormData();
    for (const [k, v] of Object.entries(fields)) fd.append(k, v);
    fd.append('access_token', token);
    if (file) fd.append('source', new Blob([new Uint8Array(file.buf)], { type: file.mime }), file.name);
    return fd;
  };
  if (video) {
    const buf = await video.bytes();
    await beforeSend();
    const r = await graph(`${GRAPH_VIDEO()}/${pageId}/videos`, { method: 'POST', body: form({ description: p.text }, { buf, mime: video.mime, name: 'video.mp4' }) }, 'video post');
    return { id: r.id, url: `https://www.facebook.com/${pageId}/videos/${r.id}` };
  }
  if (images.length === 1) {
    const buf = await images[0].bytes();
    await beforeSend();
    const r = await graph(`${GRAPH()}/${pageId}/photos`, { method: 'POST', body: form({ caption: p.text, published: 'true' }, { buf, mime: images[0].mime, name: 'image' }) }, 'photo post');
    const id = r.post_id || r.id;
    return { id, url: `https://www.facebook.com/${id}` };
  }
  const attached: string[] = [];
  for (const img of images) {
    // Unpublished photos are not visible; safe to retry.
    const r = await graph(`${GRAPH()}/${pageId}/photos`, { method: 'POST', body: form({ published: 'false' }, { buf: await img.bytes(), mime: img.mime, name: 'image' }) }, 'photo upload');
    attached.push(r.id);
  }
  const body = new URLSearchParams({ message: p.text, access_token: token });
  if (p.link && !attached.length) body.set('link', p.link);
  attached.forEach((id, i) => body.set(`attached_media[${i}]`, JSON.stringify({ media_fbid: id })));
  await beforeSend();
  const r = await graph(`${GRAPH()}/${pageId}/feed`, { method: 'POST', body }, 'post');
  return { id: r.id, url: `https://www.facebook.com/${r.id}` };
}

async function waitForContainer(id: string, token: string) {
  for (let i = 0; i < 60; i++) {
    const s = await graph(`${GRAPH()}/${id}?fields=status_code,status&access_token=${encodeURIComponent(token)}`, {}, 'media processing');
    if (s.status_code === 'FINISHED') return;
    if (s.status_code === 'ERROR' || s.status_code === 'EXPIRED') throw new MetaError(`Instagram could not process the media: ${s.status ?? s.status_code}`, 400, false);
    await new Promise((r) => setTimeout(r, i < 5 ? 2000 : 5000));
  }
  throw new MetaError('Instagram is still processing the media; will retry.', 0, true);
}

/** Instagram post: single image, carousel (2–10) or reel. Media must be reachable at publicUrl. */
export async function publishInstagram(igId: string, token: string, p: { caption: string; media: MediaItem[] }, beforeSend: () => Promise<void>): Promise<{ id: string; url: string }> {
  if (!p.media.length) throw new MetaError('Instagram posts need an image or a video.', 400, false);
  if (mock()) {
    await beforeSend(); takeMockFailure();
    const id = `ig_${Date.now()}${Math.floor(Math.random() * 1000)}`;
    metaMock.posts.push({ platform: 'INSTAGRAM', target: igId, text: p.caption, media: p.media.map((m) => m.kind), id });
    return { id, url: `https://www.instagram.com/p/${id}/` };
  }
  const post = (path: string, fields: Record<string, string>, stage: string) => graph(`${GRAPH()}/${path}`, { method: 'POST', body: new URLSearchParams({ ...fields, access_token: token }) }, stage);
  const video = p.media.find((m) => m.kind === 'video');
  let creation: string;
  if (video) {
    creation = (await post(`${igId}/media`, { media_type: 'REELS', video_url: video.publicUrl, caption: p.caption, share_to_feed: 'true' }, 'reel upload')).id;
    await waitForContainer(creation, token);
  } else if (p.media.length === 1) {
    creation = (await post(`${igId}/media`, { image_url: p.media[0].publicUrl, caption: p.caption }, 'image upload')).id;
    await waitForContainer(creation, token);
  } else {
    const children: string[] = [];
    for (const m of p.media.slice(0, 10)) children.push((await post(`${igId}/media`, { image_url: m.publicUrl, is_carousel_item: 'true' }, 'carousel image upload')).id);
    for (const c of children) await waitForContainer(c, token);
    creation = (await post(`${igId}/media`, { media_type: 'CAROUSEL', children: children.join(','), caption: p.caption }, 'carousel upload')).id;
    await waitForContainer(creation, token);
  }
  await beforeSend();
  const r = await post(`${igId}/media_publish`, { creation_id: creation }, 'publish');
  let url = `https://www.instagram.com/`;
  try { url = (await graph(`${GRAPH()}/${r.id}?fields=permalink&access_token=${encodeURIComponent(token)}`, {}, 'permalink')).permalink || url; } catch { /* the post is live; the link is optional */ }
  return { id: r.id, url };
}

/** Facebook text: caption, then hashtags as #tags. */
export const facebookText = (caption: string, hashtags: string[]) => (caption.trim() + (hashtags.length ? `\n\n${hashtags.map((t) => `#${t.replace(/[^\p{L}\p{N}_]/gu, '')}`).join(' ')}` : '')).slice(0, 63_206);

/** Instagram caption: at most 2,200 characters and 30 hashtags. Links in captions are not clickable. */
export const instagramCaption = (caption: string, hashtags: string[]) => {
  const tags = hashtags.slice(0, 30).map((t) => `#${t.replace(/[^\p{L}\p{N}_]/gu, '')}`).join(' ');
  const room = 2200 - (tags ? tags.length + 2 : 0);
  return (caption.trim().slice(0, room) + (tags ? `\n\n${tags}` : '')).slice(0, 2200);
};
