/**
 * Post studio: edit on the left, see exactly what LinkedIn, Facebook or Instagram will show on the right.
 * One primary action at a time, following the post's state: send for approval → schedule → publish.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { ArrowLeft, Sparkles, LayoutTemplate, Upload, Clapperboard, Send, CalendarClock, X, ExternalLink, CheckCircle2, AlertTriangle, Trash2, Monitor, Smartphone } from 'lucide-react';
import { AgencyPage } from '../../../../shared/layout/AppShell';
import { useApi } from '../../../../shared/lib/useApi';
import { api } from '../../../../shared/lib/api';
import { useSession } from '../../../../shared/lib/session';
import { Button, Field, Input, Select, Textarea, TagInput, Status, ErrorNote, Notice, Segmented, cx } from '../../../../shared/ui/core';
import { Modal } from '../../../../shared/ui/overlay';
import { LinkedInPreview } from '../../../../shared/ui/LinkedInPreview';
import { FacebookPreview, InstagramPreview } from '../../../../shared/ui/MetaPreviews';
import { LinkedinIcon, FacebookIcon, InstagramIcon } from '../../../../shared/ui/platform-icons';
import { PageSkeleton } from '../../../../shared/ui/skeleton';
import { useToast } from '../../../../shared/ui/toast';
import { fmtDate, timeAgo, toLocalInput } from '../../../../shared/lib/format';
import { STATUS_UI } from '../../components/status';
import { isLocalUrl, renameCta, withCtaLink, withoutCtaLink } from '../../components/cta';
import { ImageStudio } from '../../components/ImageStudio';

export default function PostStudioPage() {
  return <AgencyPage title="Post" width="wide"><PostStudio /></AgencyPage>;
}

const EDITABLE = ['DRAFT', 'CHANGES_REQUESTED', 'IN_REVIEW', 'APPROVED', 'SCHEDULED', 'FAILED'];
export const PLATFORM: Record<string, { name: string; target: string; kind: string; captionMax: number; maxImages: number }> = {
  LINKEDIN: { name: 'LinkedIn', target: 'Publish as', kind: 'LINKEDIN', captionMax: 3000, maxImages: 9 },
  FACEBOOK: { name: 'Facebook', target: 'Facebook Page', kind: 'FACEBOOK', captionMax: 3000, maxImages: 10 },
  INSTAGRAM: { name: 'Instagram', target: 'Instagram account', kind: 'INSTAGRAM', captionMax: 2200, maxImages: 10 },
};
/** Accounts a post can go to on a platform, from that platform's connection. */
export function targetsOf(platform: string, conn: any): Array<{ id: string; name: string; sub?: string; picture?: string | null }> {
  const m = conn?.meta ?? {};
  if (platform === 'FACEBOOK') return (m.pages ?? []).map((x: any) => ({ id: x.id, name: x.name, sub: 'Facebook Page', picture: x.picture }));
  if (platform === 'INSTAGRAM') return (m.accounts ?? []).map((x: any) => ({ id: x.id, name: `@${x.username}`, sub: `Linked to ${x.pageName}`, picture: x.picture }));
  return (m.authors ?? []).map((x: any) => ({ id: x.urn, name: x.name, sub: x.type === 'ORGANIZATION' ? 'Company page' : undefined }));
}
const defaultTargetOf = (platform: string, conn: any) => platform === 'FACEBOOK' ? conn?.meta?.defaultPage : platform === 'INSTAGRAM' ? conn?.meta?.defaultAccount : conn?.meta?.defaultAuthor;

function PostStudio() {
  const { id } = useParams();
  const { data, error, reload } = useApi<any>(`/content/${id}`);
  const item = data?.content;
  const { data: cust } = useApi<any>(item ? `/customers/${item.customerId}` : null);
  const { data: forms } = useApi<any>(item ? `/forms?customerId=${item.customerId}` : null);
  const { user } = useSession();
  const navigate = useNavigate();
  const toast = useToast();
  const [f, setF] = useState<any>(null);
  const [saving, setSaving] = useState(false);
  const [studio, setStudio] = useState(false);
  const [schedule, setSchedule] = useState(false);
  const [approve, setApprove] = useState(false);
  const [resolve, setResolve] = useState(false);
  const [device, setDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [err, setErr] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => { if (item) setF({ title: item.title, headline: item.headline ?? '', caption: item.caption, hashtags: item.hashtags, cta: item.cta ?? '', formId: item.formId ?? '' }); }, [item?.id, item?.updatedAt]); // eslint-disable-line
  const dirty = useMemo(() => f && item && (f.title !== item.title || f.headline !== (item.headline ?? '') || f.caption !== item.caption || JSON.stringify(f.hashtags) !== JSON.stringify(item.hashtags) || f.cta !== (item.cta ?? '') || f.formId !== (item.formId ?? '')), [f, item]);

  if (error) return <ErrorNote>{error}</ErrorNote>;
  if (!item || !f) return <PageSkeleton />;
  const editable = EDITABLE.includes(item.status);
  const platform = item.platform || 'LINKEDIN';
  const P = PLATFORM[platform];
  const conn = cust?.connections?.find((c: any) => c.kind === P.kind);
  const targets = targetsOf(platform, conn);
  const defaultTarget = item.authorUrn ?? defaultTargetOf(platform, conn);
  const author = targets.find((a) => a.id === defaultTarget) ?? targets[0];
  const setPlatform = async (next: string) => {
    if (next === platform) return;
    try {
      if (dirty && !(await save(true))) return;
      const r = await api.patch(`/content/${item.id}`, { platform: next });
      if (r.content.status === 'DRAFT' && item.status !== 'DRAFT') toast.info('Approval withdrawn', `The post now goes to ${PLATFORM[next].name}, so it needs approval again.`);
      reload();
    } catch (e: any) { toast.error(`Cannot switch to ${PLATFORM[next].name}`, e.message); }
  };
  const video = item.media.find((m: any) => m.kind === 'video') ?? null;
  const images = item.media.filter((m: any) => m.kind === 'image');

  const save = async (silent = false) => {
    setSaving(true); setErr(null);
    try {
      const r = await api.patch(`/content/${item.id}`, { ...f, headline: f.headline || null, cta: f.cta || null, formId: f.formId || null });
      if (r.content.status === 'DRAFT' && item.status !== 'DRAFT') toast.info('Approval withdrawn', 'The post changed after approval, so it is back in Draft.');
      else if (!silent) toast.success('Saved');
      await reload();
      return true;
    } catch (e: any) { setErr(e.message); return false; } finally { setSaving(false); }
  };
  const act = async (path: string, body: any = {}, msg?: string) => {
    setErr(null);
    try { if (dirty && !(await save(true))) return; await api.post(`/content/${item.id}/${path}`, body); if (msg) toast.success(msg); reload(); return true; }
    catch (e: any) { setErr(e.message); toast.error('Not done', e.message); return false; }
  };
  const form = forms?.forms?.find((x: any) => x.id === f.formId);
  const insertLink = () => { if (form) setF({ ...f, caption: withCtaLink(f.caption, f.cta, form.url) }); };
  /** Choosing a form links the call to action to it; choosing none takes the link out. */
  const chooseForm = (formId: string) => {
    const next = forms?.forms?.find((x: any) => x.id === formId);
    setF({ ...f, formId, caption: next ? withCtaLink(f.caption, f.cta, next.url, form?.url) : form ? withoutCtaLink(f.caption, form.url) : f.caption });
  };
  /** Media made outside VoilaMark: one video replaces everything; images are added (up to nine). */
  const uploadOwn = async (files: File[]) => {
    setUploading(true);
    try {
      const vids = files.filter((f) => f.type.startsWith('video/') || /\.(mp4|mov|m4v)$/i.test(f.name));
      if (vids.length > 1 || (vids.length && files.length > 1)) throw new Error(`Choose one video on its own, or up to ${P.maxImages} images.`);
      if (vids.length) {
        if (vids[0].size > 200 * 1024 * 1024) throw new Error('Videos must be 200 MB or smaller.');
        const fd = new FormData(); fd.append('customerId', item.customerId); fd.append('file', vids[0]);
        const r = await api.post('/assets/media', fd);
        await api.patch(`/content/${item.id}`, { mediaAssetIds: [r.asset.id, ...(r.poster ? [r.poster.id] : [])] });
        toast.success('Video attached', platform === 'INSTAGRAM' ? 'It will be published as a Reel.' : `It will be published as a ${P.name} video post.`);
      } else {
        const keep = video ? [] : images.map((m: any) => m.id);
        if (keep.length + files.length > P.maxImages) throw new Error(`A ${P.name} post can carry up to ${P.maxImages} images.`);
        const ids: string[] = [];
        for (const f of files) {
          const fd = new FormData(); fd.append('customerId', item.customerId); fd.append('file', f);
          ids.push((await api.post('/assets/media', fd)).asset.id);
        }
        await api.patch(`/content/${item.id}`, { mediaAssetIds: [...keep, ...ids] });
        toast.success(files.length > 1 ? `${files.length} images attached` : 'Image attached');
      }
      reload();
    } catch (e: any) { toast.error('Upload failed', e.message); } finally { setUploading(false); }
  };
  const useImage = async (assetId: string) => {
    await api.patch(`/content/${item.id}`, { mediaAssetIds: [assetId] });
    setStudio(false); reload(); toast.success('Image attached');
  };

  const primary = (() => {
    switch (item.status) {
      case 'DRAFT': case 'CHANGES_REQUESTED': return <Button variant="primary" icon={<Send className="size-4" />} onClick={() => act('submit', {}, 'Sent to the customer for approval')}>Send for approval</Button>;
      case 'IN_REVIEW': return user?.role === 'SUPER_ADMIN' ? <Button variant="secondary" onClick={() => setApprove(true)}>Record customer approval</Button> : <Status tone="warning">Waiting for the customer</Status>;
      case 'APPROVED': case 'FAILED': return <Button variant="primary" icon={<CalendarClock className="size-4" />} onClick={() => setSchedule(true)}>Schedule</Button>;
      case 'SCHEDULED': return <><Button variant="ghost" onClick={() => act('unschedule', {}, 'Unscheduled')}>Unschedule</Button><Button variant="primary" icon={<CalendarClock className="size-4" />} onClick={() => setSchedule(true)}>Reschedule</Button></>;
      case 'UNCERTAIN': return <Button variant="primary" icon={<AlertTriangle className="size-4" />} onClick={() => setResolve(true)}>Confirm what happened</Button>;
      case 'PUBLISHED': return item.externalUrl ? <a href={item.externalUrl} target="_blank" rel="noreferrer noopener"><Button variant="primary" iconRight={<ExternalLink className="size-4" />}>View on {P.name}</Button></a> : null;
      default: return null;
    }
  })();

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Link to={`/marketing?customer=${item.customerId}`} className="inline-flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground hover:text-foreground"><ArrowLeft className="size-3.5" /> Marketing</Link>
        <span className="text-muted-foreground/50">/</span>
        <span className="text-[13px] text-muted-foreground">{cust?.customer?.name}</span>
      </div>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2"><h1 className="t-title truncate">{item.title}</h1><Status tone={STATUS_UI[item.status].tone}>{STATUS_UI[item.status].label}</Status></div>
          <p className="mt-0.5 text-[13px] text-muted-foreground">
            {item.status === 'SCHEDULED' && <>Publishes {fmtDate(item.scheduledAt, true)} as {author?.name ?? 'the connected account'}</>}
            {item.status === 'PUBLISHED' && <>Published {fmtDate(item.publishedAt, true)}</>}
            {['FAILED', 'UNCERTAIN'].includes(item.status) && <span className="text-error">{item.lastError}</span>}
            {['DRAFT', 'CHANGES_REQUESTED', 'IN_REVIEW', 'APPROVED'].includes(item.status) && <>Edited {timeAgo(item.updatedAt)}</>}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {editable && dirty && <Button loading={saving} onClick={() => save()}>Save changes</Button>}
          {primary}
        </div>
      </div>
      {err && <div className="mb-4"><ErrorNote>{err}</ErrorNote></div>}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(380px,460px)]">
        <div className="flex min-w-0 flex-col gap-5">
          <section className="surface p-5">
            <div className="grid gap-4">
              <Field label="Publish to" hint={platform === 'INSTAGRAM' ? 'Instagram needs an image or a video. Links in the caption are not clickable there.' : platform === 'FACEBOOK' ? 'Posts to a Facebook Page the customer manages.' : undefined}>
                <Segmented value={platform} onChange={(v) => editable && setPlatform(v)} items={[
                  { value: 'LINKEDIN', label: <span className="flex items-center gap-1.5"><LinkedinIcon className="size-3.5" />LinkedIn</span> },
                  { value: 'FACEBOOK', label: <span className="flex items-center gap-1.5"><FacebookIcon className="size-3.5" />Facebook</span> },
                  { value: 'INSTAGRAM', label: <span className="flex items-center gap-1.5"><InstagramIcon className="size-3.5" />Instagram</span> },
                ]} />
              </Field>
              <Field label="Internal title"><Input value={f.title} disabled={!editable} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
              <Field label="Caption" aside={<span className={cx('text-[12px] tabular', f.caption.length > P.captionMax - 200 ? 'text-error' : 'text-muted-foreground')}>{f.caption.length} / {P.captionMax.toLocaleString('en-IN')}</span>} hint={platform === 'INSTAGRAM' ? 'Instagram shows about 125 characters before “… more”.' : 'The first two lines show before “…more”. Make them count.'}>
                <Textarea rows={11} value={f.caption} disabled={!editable} onChange={(e) => setF({ ...f, caption: e.target.value })} className="text-[14.5px]" />
              </Field>
              <Field label="Hashtags" hint="Three to five relevant tags work best."><TagInput value={f.hashtags} onChange={(hashtags) => setF({ ...f, hashtags: hashtags.map((h) => h.replace(/^#/, '').replace(/\s+/g, '')) })} max={12} hashtags placeholder="#Hyderabad, #Hospitals, #Doctors" /></Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Headline on the image"><Input value={f.headline} disabled={!editable} onChange={(e) => setF({ ...f, headline: e.target.value })} /></Field>
                <Field label="Call to action"><Input value={f.cta} disabled={!editable} onChange={(e) => setF({ ...f, cta: e.target.value, caption: form ? renameCta(f.caption, f.cta, e.target.value, form.url) : f.caption })} /></Field>
              </div>
              <Field label="Enquiry form" hint={f.formId ? 'Visitors who use this link land on the customer’s branded form; their enquiry goes straight to the customer’s Leads.' : 'Attach a form to capture enquiries from this post.'}
                aside={form && editable && !f.caption.includes(form.url) && <button onClick={insertLink} className="text-[12.5px] font-semibold text-primary hover:underline">Insert link in caption</button>}>
                <Select value={f.formId} disabled={!editable} onChange={(e) => chooseForm(e.target.value)}>
                  <option value="">No form</option>
                  {forms?.forms?.map((x: any) => <option key={x.id} value={x.id}>{x.name}{x.isActive ? '' : ' (inactive)'}</option>)}
                </Select>
              </Field>
            </div>
          </section>

          <section className="surface p-5">
            <div className="mb-3 flex items-center justify-between"><h2 className="t-section">Media</h2>{item.media.length > 0 && editable && <Button size="xs" variant="ghost" icon={<Trash2 className="size-3.5" />} onClick={async () => { await api.patch(`/content/${item.id}`, { mediaAssetIds: [] }); reload(); }}>Remove all</Button>}</div>
            {item.media.length > 0 && (
              <div className="mb-4 flex flex-wrap gap-2">
                {(video ? [video] : images).map((m: any) => (
                  <div key={m.id} className="group relative">
                    {m.kind === 'video' ? <video src={m.url} controls className="max-h-56 rounded-md border border-border" /> : <img src={m.url} alt="" className="h-28 w-28 rounded-md border border-border object-cover" />}
                    {editable && <button aria-label="Remove" onClick={async () => { await api.patch(`/content/${item.id}`, { mediaAssetIds: item.media.filter((x: any) => x.id !== m.id && !(m.kind === 'video' && x.kind === 'poster')).map((x: any) => x.id) }); reload(); }} className="absolute right-1 top-1 rounded bg-black/60 p-1 text-white opacity-0 transition-opacity group-hover:opacity-100 focus:opacity-100"><X className="size-3.5" /></button>}
                  </div>
                ))}
                {!video && images.length > 1 && <p className="w-full text-[12px] text-muted-foreground">{images.length} images will be published as {platform === 'INSTAGRAM' ? 'a carousel' : 'a multi-image post'}.</p>}
              </div>
            )}
            {editable && (
              <div className="grid gap-2 sm:grid-cols-2">
                <MediaAction icon={<Upload className="size-4" />} title={uploading ? 'Uploading…' : 'Upload your own'} hint={`Images (up to ${P.maxImages}) or one MP4/MOV video made elsewhere`} onClick={() => !uploading && fileRef.current?.click()} />
                <input ref={fileRef} type="file" multiple accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime" className="hidden" onChange={(e) => { const fs = [...(e.target.files ?? [])]; e.target.value = ''; if (fs.length) uploadOwn(fs); }} />
                <MediaAction icon={<Sparkles className="size-4" />} title="Generate images" hint="AI photography from art direction" onClick={() => setStudio(true)} />
                <MediaAction icon={<LayoutTemplate className="size-4" />} title={data.design ? 'Open design' : 'Design a graphic'} hint={data.design ? data.design.name : 'Layered editor with brand fonts and logo'} onClick={async () => {
                  if (data.design) return navigate(`/marketing/design/${data.design.id}?customer=${item.customerId}`);
                  const r = await api.post('/designs', { customerId: item.customerId, contentId: item.id, aspect: '1:1', template: 'statement', headline: f.headline || item.title });
                  navigate(`/marketing/design/${r.design.id}?customer=${item.customerId}`);
                }} />
                <MediaAction icon={<Clapperboard className="size-4" />} title={item.videoId ? 'Open video' : 'Make a video'} hint="Script, scenes, subtitles, logo end card" onClick={async () => {
                  if (item.videoId) return navigate(`/marketing/video/${item.videoId}?customer=${item.customerId}`);
                  const r = await api.post('/videos', { customerId: item.customerId, contentId: item.id, objective: item.objective || item.title, seconds: 20, aspect: '1:1' });
                  navigate(`/marketing/video/${r.video.id}?customer=${item.customerId}`);
                }} />
              </div>
            )}
          </section>
        </div>

        <aside className="flex min-w-0 flex-col gap-5 xl:sticky xl:top-6 xl:self-start">
          <div>
            <div className="mb-2 flex items-center justify-between"><p className="t-label">Preview</p><Segmented size="xs" value={device} onChange={setDevice} items={[{ value: 'desktop', label: <Monitor className="size-3.5" />, title: 'Desktop' }, { value: 'mobile', label: <Smartphone className="size-3.5" />, title: 'Mobile' }]} /></div>
            <div className={cx('mx-auto', device === 'mobile' ? 'max-w-[360px]' : 'max-w-[555px]')}>
              {platform === 'LINKEDIN' && <LinkedInPreview author={author?.name ?? cust?.customer?.name ?? ''} authorSub={author?.sub ?? cust?.customer?.industry} avatarUrl={cust?.brand?.logoUrl} caption={f.caption} hashtags={f.hashtags}
                mediaUrl={(video ?? images[0])?.url} mediaKind={video ? 'video' : 'image'} mediaPlaceholder={!item.media.length ? (data.concept?.visual ? `Visual direction: ${data.concept.visual.subject}` : 'No media attached') : undefined} />}
              {platform === 'FACEBOOK' && <FacebookPreview author={author?.name ?? cust?.customer?.name ?? ''} avatarUrl={author?.picture ?? cust?.brand?.logoUrl} caption={f.caption} hashtags={f.hashtags} mediaUrl={(video ?? images[0])?.url} mediaKind={video ? 'video' : 'image'} mediaCount={video ? 1 : images.length} />}
              {platform === 'INSTAGRAM' && <InstagramPreview author={author?.name ?? cust?.customer?.name ?? ''} avatarUrl={author?.picture ?? cust?.brand?.logoUrl} caption={f.caption} hashtags={f.hashtags} mediaUrl={(video ?? images[0])?.url} mediaKind={video ? 'video' : 'image'} mediaCount={video ? 1 : images.length} />}
            </div>
            {form && f.caption.includes(form.url) ? (
              <div className="mt-3 rounded-md border border-border bg-card px-3 py-2.5 text-[13px]">
                <p className="text-[12px] text-muted-foreground">Call to action</p>
                <a href={form.url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1.5 font-semibold text-primary hover:underline">{f.cta || 'Enquire here'}<ExternalLink className="size-3.5" /></a>
                {isLocalUrl(form.url) && <p className="mt-1 text-[12.5px] text-warning">This link opens only on this computer. Publish the post after VoilaMark is on a public address.</p>}
              </div>
            ) : editable && f.cta && <p className="mt-3 text-[12.5px] text-muted-foreground">“{f.cta}” has no link. Choose an enquiry form to add one.</p>}
          </div>
          <section className="surface">
            <h3 className="border-b border-border px-4 py-3 t-section">History</h3>
            <ol className="max-h-72 overflow-y-auto px-4 py-3 scrollbar-thin">
              {data.events.map((e: any) => (
                <li key={e.id} className="flex gap-2.5 pb-3 text-[13px] last:pb-0">
                  <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-border-strong" />
                  <div className="min-w-0"><p><span className="font-semibold">{e.actor?.name ?? 'VoilaMark'}</span> {eventLabel(e.action)}</p>{e.comment && <p className="mt-0.5 rounded bg-muted px-2 py-1 text-[12.5px]">{e.comment}</p>}<p className="text-[12px] text-muted-foreground">{timeAgo(e.createdAt)}</p></div>
                </li>
              ))}
            </ol>
            {data.attempts.length > 0 && (
              <div className="border-t border-border px-4 py-3">
                <p className="t-overline mb-1.5 uppercase">Publishing attempts</p>
                {data.attempts.map((a: any) => <p key={a.id} className="text-[12.5px]"><Status tone={a.status === 'SUCCEEDED' ? 'success' : a.status === 'SENDING' ? 'info' : a.status === 'UNCERTAIN' ? 'warning' : 'error'}>{a.status.toLowerCase().replace('_', ' ')}</Status> <span className="text-muted-foreground">{fmtDate(a.startedAt, true)}{a.httpStatus ? ` · HTTP ${a.httpStatus}` : ''}{a.error ? ` · ${a.error}` : ''}</span></p>)}
              </div>
            )}
          </section>
        </aside>
      </div>

      <ImageStudio open={studio} onClose={() => setStudio(false)} customerId={item.customerId} contentId={item.id} initial={data.concept?.visual} headline={f.headline || item.title} onUseImage={useImage} />
      {schedule && <ScheduleModal item={item} platform={platform} targets={targets} defaultTarget={defaultTarget} connected={conn?.status === 'CONNECTED'} onClose={() => setSchedule(false)} onDone={() => { setSchedule(false); reload(); }} />}
      {approve && <OnBehalfModal onClose={() => setApprove(false)} onConfirm={async (comment) => { if (await act('approve', { comment }, 'Approval recorded')) setApprove(false); }} />}
      {resolve && <ResolveModal platform={P.name} onClose={() => setResolve(false)} onConfirm={async (body) => { if (await act('resolve', body, 'Status updated')) setResolve(false); }} />}
    </>
  );
}

function eventLabel(a: string) {
  return ({ CREATED: 'created this post', SUBMITTED: 'sent it for approval', APPROVED: 'approved it', CHANGES_REQUESTED: 'requested changes', SCHEDULED: 'scheduled it', UNSCHEDULED: 'unscheduled it', EDITED: 'edited it', EDITED_APPROVAL_RESET: 'edited it after approval (approval withdrawn)', MEDIA_UPDATED: 'updated the media', PUBLISHED: 'published it', FAILED: 'could not publish it', UNCERTAIN: 'did not get a confirmation from the platform', RESOLVED_PUBLISHED: 'confirmed it is live', RESOLVED_NOT_PUBLISHED: 'confirmed it was not published', ARCHIVED: 'archived it', PUBLISHING: 'started publishing' } as Record<string, string>)[a] ?? a.toLowerCase();
}

function MediaAction({ icon, title, hint, onClick }: { icon: React.ReactNode; title: string; hint: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className="flex items-start gap-3 rounded-lg border border-border p-3 text-left transition-colors hover:border-primary/40 hover:bg-soft/60">
      <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-soft text-primary">{icon}</span>
      <span className="min-w-0"><span className="block text-[13.5px] font-semibold">{title}</span><span className="block truncate text-[12px] text-muted-foreground">{hint}</span></span>
    </button>
  );
}

function ScheduleModal({ item, platform, targets, defaultTarget, connected, onClose, onDone }: { item: any; platform: string; targets: Array<{ id: string; name: string; sub?: string }>; defaultTarget?: string; connected: boolean; onClose: () => void; onDone: () => void }) {
  const P = PLATFORM[platform];
  const next = new Date(Date.now() + 86400_000); next.setHours(10, 0, 0, 0);
  const [when, setWhen] = useState(toLocalInput(item.scheduledAt ?? next));
  const [author, setAuthor] = useState(defaultTarget ?? targets[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const toast = useToast();
  const go = async (now = false) => {
    setBusy(true); setErr(null);
    try {
      await api.post(`/content/${item.id}/schedule`, { scheduledAt: now ? 'now' : new Date(when).toISOString(), authorUrn: author });
      toast.success(now ? 'Publishing now' : 'Scheduled', now ? `VoilaMark will show the result as soon as ${P.name} confirms it.` : `Publishes ${fmtDate(new Date(when), true)}. The worker publishes it even if no one is signed in.`);
      onDone();
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title={`Schedule on ${P.name}`} description="Only the approved version is published. Any edit withdraws the approval."
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} disabled={!connected} onClick={() => go(true)}>Publish now</Button><Button variant="primary" loading={busy} disabled={!connected} onClick={() => go(false)}>Schedule</Button></>}>
      <div className="flex flex-col gap-4">
        {!connected && <Notice tone="warning" title={`${P.name} is not connected`}>Connect the customer's {platform === 'FACEBOOK' ? 'Facebook Page' : `${P.name} account`} in Customers → Connected accounts first.</Notice>}
        {err && <ErrorNote>{err}</ErrorNote>}
        <Field label="Date and time"><Input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} /></Field>
        <Field label={P.target}><Select value={author} onChange={(e) => setAuthor(e.target.value)}>{targets.map((a) => <option key={a.id} value={a.id}>{a.name}{a.sub ? ` (${a.sub.toLowerCase()})` : ''}</option>)}</Select></Field>
      </div>
    </Modal>
  );
}

function OnBehalfModal({ onClose, onConfirm }: { onClose: () => void; onConfirm: (comment: string) => void }) {
  const [c, setC] = useState('');
  return (
    <Modal open onClose={onClose} title="Record the customer's approval" description="Use this only when the customer approved outside VoilaMark. The note is kept in the audit log."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={c.trim().length < 5} onClick={() => onConfirm(c)} icon={<CheckCircle2 className="size-4" />}>Record approval</Button></>}>
      <Field label="How did they approve?"><Input value={c} onChange={(e) => setC(e.target.value)} placeholder="Approved by Dr Rao on WhatsApp, 3 Jan 10:40" /></Field>
    </Modal>
  );
}

function ResolveModal({ platform, onClose, onConfirm }: { platform: string; onClose: () => void; onConfirm: (b: any) => void }) {
  const [url, setUrl] = useState('');
  return (
    <Modal open onClose={onClose} title={`Did this post appear on ${platform}?`} description={`${platform} did not confirm the result. VoilaMark will not retry on its own, so the post cannot be published twice. Check the profile or page, then tell us.`}
      footer={<><Button variant="ghost" onClick={onClose} icon={<X className="size-4" />}>Not sure yet</Button><Button onClick={() => onConfirm({ outcome: 'not_published' })}>It is not there</Button><Button variant="primary" disabled={!url.startsWith('https://')} onClick={() => onConfirm({ outcome: 'published', url })}>It is live</Button></>}>
      <Field label="Link to the post (if it is live)"><Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" /></Field>
    </Modal>
  );
}
