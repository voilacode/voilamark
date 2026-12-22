/**
 * Video studio: script and storyboard on a horizontal scene strip; pick an image per scene;
 * render with FFmpeg (subtle motion, subtitles, logo end card).
 */
import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { ArrowLeft, Clapperboard, Plus, Trash2, ImageIcon, RefreshCw, Download } from 'lucide-react';
import { AgencyPage } from '../../../../shared/layout/AppShell';
import { useApi } from '../../../../shared/lib/useApi';
import { api } from '../../../../shared/lib/api';
import { Button, Field, Input, Textarea, Toggle, Segmented, Status, ErrorNote, Notice, cx } from '../../../../shared/ui/core';
import { Modal } from '../../../../shared/ui/overlay';
import { PageSkeleton, Skeleton } from '../../../../shared/ui/skeleton';
import { useToast } from '../../../../shared/ui/toast';

export default function VideoStudioPage() {
  return <AgencyPage title="Video studio"><VideoStudio /></AgencyPage>;
}

function VideoStudio() {
  const { id } = useParams();
  const { data, reload } = useApi<any>(`/videos/${id}`);
  const v = data?.video;
  const [scenes, setScenes] = useState<any[]>([]);
  const [meta, setMeta] = useState({ title: '', subtitles: true, logoOutro: true, aspect: '1:1' });
  const [active, setActive] = useState(0);
  const [pick, setPick] = useState(false);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const working = v && ['SCRIPTING', 'QUEUED', 'RENDERING'].includes(v.status);
  useEffect(() => { if (!working) return; const t = setInterval(reload, 2000); return () => clearInterval(t); }, [working, reload]);
  useEffect(() => { if (v && v.status !== 'SCRIPTING') { setScenes(v.scenes); setMeta({ title: v.title, subtitles: v.subtitles, logoOutro: v.logoOutro, aspect: v.aspect }); } }, [v?.id, v?.status, v?.updatedAt]); // eslint-disable-line

  if (!v) return <PageSkeleton />;
  if (v.status === 'SCRIPTING') return <div className="mx-auto max-w-xl py-16 text-center"><RefreshCw className="mx-auto size-5 animate-spin text-primary" /><p className="t-section mt-3">Writing the script and storyboard…</p><p className="mt-1 text-[13px] text-muted-foreground">Usually under a minute.</p></div>;
  const total = scenes.reduce((a, s) => a + Number(s.durationSec || 0), 0) + (meta.logoOutro ? 2.8 : 0);
  const s = scenes[active];
  const set = (i: number, p: any) => setScenes(scenes.map((x, j) => (j === i ? { ...x, ...p } : x)));

  const save = async () => { await api.put(`/videos/${v.id}`, { ...meta, scenes: scenes.map(({ imageUrl, ...x }) => x) }); };
  const renderNow = async () => {
    setBusy(true);
    try { await save(); await api.post(`/videos/${v.id}/render`); toast.info('Rendering started', 'This takes about a minute.'); reload(); }
    catch (e: any) { toast.error('Cannot render', e.message); } finally { setBusy(false); }
  };

  return (
    <>
      <Link to={`/marketing?customer=${v.customerId}`} className="mb-3 inline-flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground hover:text-foreground"><ArrowLeft className="size-3.5" /> Marketing</Link>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <input value={meta.title} onChange={(e) => setMeta({ ...meta, title: e.target.value })} className="t-title w-full max-w-xl rounded-md bg-transparent outline-none hover:bg-muted focus:bg-muted" aria-label="Video title" />
          <p className="text-[13px] text-muted-foreground">{scenes.length} scenes · about {Math.round(total)} seconds · {meta.aspect} · rendered with FFmpeg (no paid video provider)</p>
        </div>
        <div className="flex items-center gap-2">
          {v.status === 'READY' && <Status tone="success">Rendered</Status>}{v.status === 'FAILED' && <Status tone="error">Render failed</Status>}{working && <Status tone="info">Rendering</Status>}
          <Button variant="primary" loading={busy || working} onClick={renderNow} icon={<Clapperboard className="size-4" />}>{v.status === 'READY' ? 'Render again' : 'Render video'}</Button>
        </div>
      </div>
      {v.error && <div className="mb-4"><ErrorNote>{v.error}</ErrorNote></div>}

      <div className="surface mb-5 overflow-x-auto p-3 scrollbar-thin">
        <ol className="flex gap-2">
          {scenes.map((sc, i) => (
            <li key={i}>
              <button onClick={() => setActive(i)} className={cx('flex w-[150px] flex-col overflow-hidden rounded-md border text-left', i === active ? 'border-primary ring-2 ring-primary/20' : 'border-border hover:border-border-strong')}>
                <span className="relative block aspect-video bg-muted">{sc.imageUrl ? <img src={sc.imageUrl} alt="" className="size-full object-cover" /> : <ImageIcon className="absolute inset-0 m-auto size-4 text-muted-foreground" />}<span className="absolute left-1 top-1 rounded bg-black/60 px-1 text-[10.5px] font-semibold text-white tabular">{i + 1} · {sc.durationSec}s</span></span>
                <span className="line-clamp-2 h-9 px-2 py-1 text-[11.5px] leading-tight">{sc.text}</span>
              </button>
            </li>
          ))}
          {meta.logoOutro && <li className="flex w-[110px] shrink-0 flex-col items-center justify-center rounded-md border border-dashed border-border text-center text-[11.5px] text-muted-foreground">Logo end card<br />2.8s</li>}
          <li><button onClick={() => { setScenes([...scenes, { text: 'New scene', durationSec: 3, assetId: null }]); setActive(scenes.length); }} className="flex h-full w-[60px] items-center justify-center rounded-md border border-dashed border-border text-muted-foreground hover:border-primary hover:text-primary" aria-label="Add scene"><Plus className="size-4" /></button></li>
        </ol>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(320px,420px)]">
        <div className="flex flex-col gap-5">
          {s && (
            <section className="surface p-5">
              <div className="mb-4 flex items-center justify-between"><h2 className="t-section">Scene {active + 1}</h2>{scenes.length > 1 && <Button size="xs" variant="ghost" icon={<Trash2 className="size-3.5" />} onClick={() => { setScenes(scenes.filter((_, j) => j !== active)); setActive(Math.max(0, active - 1)); }}>Remove</Button>}</div>
              <div className="grid gap-4 sm:grid-cols-[200px_1fr]">
                <button onClick={() => setPick(true)} className="relative flex aspect-video items-center justify-center overflow-hidden rounded-md border border-dashed border-border-strong bg-muted hover:border-primary">
                  {s.imageUrl ? <img src={s.imageUrl} alt="" className="size-full object-cover" /> : <span className="text-[12.5px] text-muted-foreground">Choose image</span>}
                </button>
                <div className="flex flex-col gap-3">
                  <Field label="On-screen text" hint="Shown as a subtitle. Twelve words or fewer reads best."><Input value={s.text} onChange={(e) => set(active, { text: e.target.value })} /></Field>
                  <Field label="Seconds"><Segmented size="xs" value={String(s.durationSec)} onChange={(d) => set(active, { durationSec: Number(d) })} items={['2', '3', '4', '5', '6', '8'].map((x) => ({ value: x, label: x }))} /></Field>
                  {s.visual && <p className="text-[12.5px] text-muted-foreground"><span className="font-semibold text-foreground">Suggested visual:</span> {s.visual}</p>}
                </div>
              </div>
            </section>
          )}
          <section className="surface p-5">
            <h2 className="t-section mb-3">Script</h2>
            <Textarea rows={5} value={v.script} readOnly className="bg-muted/40" />
            <div className="mt-4 flex flex-wrap items-center gap-6">
              <label className="flex items-center gap-2.5 text-[13.5px]"><Toggle checked={meta.subtitles} onChange={(subtitles) => setMeta({ ...meta, subtitles })} label="Subtitles" />Subtitles</label>
              <label className="flex items-center gap-2.5 text-[13.5px]"><Toggle checked={meta.logoOutro} onChange={(logoOutro) => setMeta({ ...meta, logoOutro })} label="Logo end card" />Logo end card</label>
              <Segmented size="xs" value={meta.aspect} onChange={(aspect) => setMeta({ ...meta, aspect })} items={['1:1', '4:5', '9:16', '16:9'].map((a) => ({ value: a, label: a }))} />
            </div>
          </section>
          <Notice title="About video generation">VoilaMark builds videos from images with motion, subtitles and the original logo, rendered by FFmpeg. Cinematic AI video (e.g. Runway) can be enabled later through its own adapter once a key and budget are approved.</Notice>
        </div>
        <aside className="surface self-start p-4">
          <p className="t-label mb-2">Rendered video</p>
          {working ? <Skeleton className="aspect-square w-full" /> : v.outputUrl ? (
            <>
              <video key={v.outputUrl} src={v.outputUrl} controls className="w-full rounded-md bg-black" />
              <a href={`${v.outputUrl}?download=1`} className="mt-3 inline-flex"><Button size="sm" icon={<Download className="size-4" />}>Download MP4</Button></a>
            </>
          ) : <p className="rounded-md bg-muted px-3 py-8 text-center text-[13px] text-muted-foreground">Choose images for the scenes, then render.</p>}
        </aside>
      </div>
      {pick && <ScenePicker customerId={v.customerId} onClose={() => setPick(false)} onPick={(a) => { set(active, { assetId: a.id, imageUrl: a.url }); setPick(false); }} />}
    </>
  );
}

function ScenePicker({ customerId, onClose, onPick }: { customerId: string; onClose: () => void; onPick: (a: any) => void }) {
  const { data } = useApi<any>(`/assets?customerId=${customerId}&kind=GENERATED_IMAGE,IMAGE,RENDER,REFERENCE`);
  return (
    <Modal open onClose={onClose} width={720} title="Choose a scene image">
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        {data?.assets?.filter((a: any) => a.mime.startsWith('image/')).map((a: any) => <button key={a.id} onClick={() => onPick(a)} className="overflow-hidden rounded-md border border-border hover:ring-2 hover:ring-primary"><img src={a.url} alt={a.name} className="aspect-square w-full object-cover" loading="lazy" /></button>)}
        {data && !data.assets.length && <p className="col-span-full text-[13px] text-muted-foreground">No images yet. Generate some in a post's image studio or upload photos in Brand assets.</p>}
      </div>
    </Modal>
  );
}
