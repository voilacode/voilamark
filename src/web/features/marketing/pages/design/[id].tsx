/**
 * Creative editor (Konva). Layers: photo, shapes, editable text, and the customer's original logo.
 * Resize, reposition, restyle; export a PNG that is attached to the post.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { Stage, Layer as KLayer, Rect, Text, Image as KImage, Transformer, Label, Tag, Group } from 'react-konva';
import type Konva from 'konva';
import { ArrowLeft, Type, Square, ImagePlus, Image as ImageIcon, Upload, Undo2, Redo2, Eye, EyeOff, Lock, Unlock, Trash2, ChevronUp, ChevronDown, Download, Check, AlignLeft, AlignCenter, AlignRight, Copy, BadgeCheck } from 'lucide-react';
import '@fontsource-variable/inter';
import '@fontsource-variable/dm-sans';
import '@fontsource-variable/playfair-display';
import '@fontsource-variable/lora';
import '@fontsource-variable/montserrat';
import { AgencyPage } from '../../../../shared/layout/AppShell';
import { useApi } from '../../../../shared/lib/useApi';
import { api } from '../../../../shared/lib/api';
import { Button, Field, IconButton, Input, Select, Textarea, Segmented, ErrorNote, cx } from '../../../../shared/ui/core';
import { Modal } from '../../../../shared/ui/overlay';
import { PageSkeleton } from '../../../../shared/ui/skeleton';
import { useToast } from '../../../../shared/ui/toast';

const FONT_MAP: Record<string, string> = {
  'Plus Jakarta Sans': 'Plus Jakarta Sans Variable', Inter: 'Inter Variable', 'DM Sans': 'DM Sans Variable', 'Playfair Display': 'Playfair Display Variable', Lora: 'Lora Variable', Montserrat: 'Montserrat Variable',
};
const FONTS = Object.keys(FONT_MAP);
const cssFont = (f: string) => FONT_MAP[f] ?? FONT_MAP['Plus Jakarta Sans'];

interface L { id: string; type: 'image' | 'text' | 'logo' | 'rect'; name: string; x: number; y: number; width: number; height?: number; rotation?: number; hidden?: boolean; locked?: boolean; [k: string]: any }
interface Doc { width: number; height: number; background: string; layers: L[] }

export default function DesignEditorPage() {
  return <AgencyPage title="Design editor" bare><Editor /></AgencyPage>;
}

function useImages(ids: string[]) {
  const [map, setMap] = useState<Record<string, HTMLImageElement>>({});
  const key = ids.join(',');
  useEffect(() => {
    let alive = true;
    for (const id of ids) {
      if (map[id]) continue;
      const img = new window.Image();
      img.onload = () => alive && setMap((m) => ({ ...m, [id]: img }));
      img.src = `/api/assets/${id}/file`;
    }
    return () => { alive = false; };
  }, [key]); // eslint-disable-line
  return map;
}

function Editor() {
  const { id } = useParams();
  const { data, error } = useApi<any>(`/designs/${id}`);
  const [doc, setDoc] = useState<Doc | null>(null);
  const [name, setName] = useState('');
  const [sel, setSel] = useState<string | null>(null);
  const [past, setPast] = useState<Doc[]>([]);
  const [future, setFuture] = useState<Doc[]>([]);
  const [saving, setSaving] = useState<'save' | 'export' | null>(null);
  const [picker, setPicker] = useState<false | 'inside' | 'background' | 'replace'>(false);
  const [fontsReady, setFontsReady] = useState(false);
  const [box, setBox] = useState({ w: 800, h: 600 });
  const wrap = useRef<HTMLDivElement>(null);
  const stage = useRef<Konva.Stage>(null);
  const tr = useRef<Konva.Transformer>(null);
  const navigate = useNavigate();
  const toast = useToast();

  useEffect(() => { if (data?.design) { setDoc(data.design.document); setName(data.design.name); } }, [data?.design?.id]); // eslint-disable-line
  useEffect(() => {
    Promise.all(FONTS.flatMap((f) => ['400', '600', '700'].map((w) => document.fonts.load(`${w} 40px "${cssFont(f)}"`)))).finally(() => setFontsReady(true));
  }, []);
  useEffect(() => {
    const el = wrap.current; if (!el) return;
    const ro = new ResizeObserver(([e]) => setBox({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el); return () => ro.disconnect();
  }, [doc !== null]); // eslint-disable-line

  const images = useImages(useMemo(() => (doc?.layers ?? []).filter((l) => l.assetId).map((l) => l.assetId), [doc]));
  const scale = doc ? Math.min((box.w - 48) / doc.width, (box.h - 48) / doc.height, 1) : 1;

  const commit = useCallback((next: Doc) => { setPast((p) => [...p.slice(-40), doc!]); setFuture([]); setDoc(next); }, [doc]);
  const update = useCallback((lid: string, patch: Partial<L>) => doc && commit({ ...doc, layers: doc.layers.map((l) => (l.id === lid ? { ...l, ...patch } : l)) }), [doc, commit]);
  const undo = () => { if (!past.length || !doc) return; setFuture((f) => [doc, ...f]); setDoc(past[past.length - 1]); setPast((p) => p.slice(0, -1)); };
  const redo = () => { if (!future.length || !doc) return; setPast((p) => [...p, doc]); setDoc(future[0]); setFuture((f) => f.slice(1)); };
  const layer = doc?.layers.find((l) => l.id === sel) ?? null;

  useEffect(() => {
    const t = tr.current; const s = stage.current;
    if (!t || !s) return;
    const node = sel && layer && !layer.locked && !layer.hidden ? s.findOne(`#${sel}`) : null;
    t.nodes(node ? [node] : []);
    t.getLayer()?.batchDraw();
  }, [sel, layer, doc]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('input,textarea,select')) return;
      if ((e.metaKey || e.ctrlKey) && e.key === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
      if (!layer || layer.locked) return;
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); commit({ ...doc!, layers: doc!.layers.filter((l) => l.id !== layer.id) }); setSel(null); }
      const step = e.shiftKey ? 10 : 1;
      const mv: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
      if (mv[e.key]) { e.preventDefault(); update(layer.id, { x: layer.x + mv[e.key][0], y: layer.y + mv[e.key][1] }); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (error) return <div className="p-8"><ErrorNote>{error}</ErrorNote></div>;
  if (!doc || !data) return <PageSkeleton />;
  const brand = data.brand;
  const swatches: string[] = [...(brand?.colors ?? []), '#FFFFFF', '#141C2C', '#172033', '#697386'];

  const add = (l: Omit<L, 'id'>) => { const nl = { ...l, id: Math.random().toString(36).slice(2, 10) } as L; commit({ ...doc, layers: [...doc.layers, nl] }); setSel(nl.id); };
  const move = (lid: string, dir: 1 | -1) => {
    const i = doc.layers.findIndex((l) => l.id === lid); const j = i + dir;
    if (j < 0 || j >= doc.layers.length) return;
    const arr = [...doc.layers]; [arr[i], arr[j]] = [arr[j], arr[i]]; commit({ ...doc, layers: arr });
  };

  const save = async () => {
    setSaving('save');
    try { await api.put(`/designs/${id}`, { name, document: doc }); toast.success('Design saved'); } catch (e: any) { toast.error('Not saved', e.message); } finally { setSaving(null); }
  };
  const render = async () => {
    setSel(null);
    await new Promise((r) => setTimeout(r, 30));
    const s = stage.current!;
    return s.toBlob({ pixelRatio: 1 / scale, mimeType: 'image/png' }) as Promise<Blob>;
  };
  const exportAttach = async () => {
    setSaving('export');
    try {
      await api.put(`/designs/${id}`, { name, document: doc });
      const blob = await render();
      const fd = new FormData(); fd.append('file', blob, `${name}.png`);
      await api.post(`/designs/${id}/export`, fd);
      toast.success(data.content ? 'Design attached to the post' : 'Design exported');
      if (data.content) navigate(`/marketing/post/${data.content.id}?customer=${data.design.customerId}`);
    } catch (e: any) { toast.error('Export failed', e.message); } finally { setSaving(null); }
  };
  const download = async () => {
    const blob = await render();
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `${name || 'design'}.png`; a.click(); URL.revokeObjectURL(a.href);
  };

  return (
    <div className="flex h-full flex-col">
      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-border bg-card px-3">
        <Link to={data.content ? `/marketing/post/${data.content.id}?customer=${data.design.customerId}` : `/marketing?customer=${data.design.customerId}`} className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted" aria-label="Back"><ArrowLeft className="size-4" /></Link>
        <input value={name} onChange={(e) => setName(e.target.value)} className="h-8 min-w-0 max-w-[260px] flex-1 rounded-md bg-transparent px-2 text-[14px] font-semibold outline-none hover:bg-muted focus:bg-muted" aria-label="Design name" />
        <span className="hidden text-[12.5px] text-muted-foreground md:inline tabular">{doc.width} × {doc.height}</span>
        <div className="ml-2 flex items-center gap-0.5 border-l border-border pl-2">
          <IconButton label="Undo (⌘Z)" onClick={undo} disabled={!past.length} className="disabled:opacity-40"><Undo2 className="size-4" /></IconButton>
          <IconButton label="Redo (⇧⌘Z)" onClick={redo} disabled={!future.length} className="disabled:opacity-40"><Redo2 className="size-4" /></IconButton>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <Button size="sm" variant="ghost" icon={<Download className="size-4" />} onClick={download} className="hidden sm:inline-flex">PNG</Button>
          <Button size="sm" loading={saving === 'save'} onClick={save}>Save</Button>
          <Button size="sm" variant="primary" loading={saving === 'export'} onClick={exportAttach} icon={<Check className="size-4" />}>{data.content ? 'Save and attach to post' : 'Export'}</Button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <aside className="hidden w-[232px] shrink-0 flex-col border-r border-border bg-card md:flex">
          <div className="grid grid-cols-4 gap-1 border-b border-border p-2">
            <ToolBtn icon={<Type className="size-4" />} label="Text" onClick={() => add({ type: 'text', name: 'Text', text: 'New text', x: doc.width * 0.1, y: doc.height * 0.1, width: doc.width * 0.6, fontSize: Math.round(doc.width * 0.045), fontFamily: brand?.headingFont ?? 'Plus Jakarta Sans', fontStyle: '600', fill: '#172033', lineHeight: 1.2, align: 'left' })} />
            <ToolBtn icon={<Square className="size-4" />} label="Shape" onClick={() => add({ type: 'rect', name: 'Shape', x: doc.width * 0.1, y: doc.height * 0.1, width: doc.width * 0.3, height: doc.height * 0.12, fill: swatches[0] ?? '#5145CD', cornerRadius: 0, opacity: 1 })} />
            <ToolBtn icon={<ImagePlus className="size-4" />} label="Image" onClick={() => setPicker('inside')} />
            <ToolBtn icon={<ImageIcon className="size-4" />} label="Backdrop" onClick={() => setPicker('background')} />
          </div>
          {brand?.logoAssetId && !doc.layers.some((l) => l.type === 'logo') && (
            <button onClick={() => { const r = images[brand.logoAssetId]; const w = doc.width * 0.18; add({ type: 'logo', name: 'Logo', assetId: brand.logoAssetId, x: doc.width * 0.06, y: doc.height * 0.06, width: w, height: r ? w * (r.height / r.width) : w / 3 }); }}
              className="mx-2 mt-2 flex items-center gap-2 rounded-md border border-dashed border-border-strong px-2.5 py-2 text-[12.5px] font-medium hover:border-primary hover:text-primary"><BadgeCheck className="size-4" /> Add the original logo</button>
          )}
          <p className="t-overline px-3 pb-1 pt-3 uppercase">Layers</p>
          <ul className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-3 scrollbar-thin">
            {[...doc.layers].reverse().map((l) => (
              <li key={l.id}>
                <div onClick={() => setSel(l.id)} className={cx('group flex h-8 cursor-pointer items-center gap-2 rounded-md px-2 text-[13px]', sel === l.id ? 'bg-soft font-semibold text-accent-foreground' : 'hover:bg-muted')}>
                  <span className="text-muted-foreground">{l.type === 'text' ? <Type className="size-3.5" /> : l.type === 'rect' ? <Square className="size-3.5" /> : l.type === 'logo' ? <BadgeCheck className="size-3.5" /> : <ImagePlus className="size-3.5" />}</span>
                  <span className={cx('min-w-0 flex-1 truncate', l.hidden && 'opacity-50')}>{l.type === 'text' ? (l.text as string).slice(0, 24) || l.name : l.name}</span>
                  <span className="flex opacity-0 group-hover:opacity-100">
                    <button aria-label="Move up" onClick={(e) => { e.stopPropagation(); move(l.id, 1); }} className="p-0.5 text-muted-foreground hover:text-foreground"><ChevronUp className="size-3.5" /></button>
                    <button aria-label="Move down" onClick={(e) => { e.stopPropagation(); move(l.id, -1); }} className="p-0.5 text-muted-foreground hover:text-foreground"><ChevronDown className="size-3.5" /></button>
                  </span>
                  <button aria-label={l.hidden ? 'Show' : 'Hide'} onClick={(e) => { e.stopPropagation(); update(l.id, { hidden: !l.hidden }); }} className="text-muted-foreground hover:text-foreground">{l.hidden ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}</button>
                  <button aria-label={l.locked ? 'Unlock' : 'Lock'} onClick={(e) => { e.stopPropagation(); update(l.id, { locked: !l.locked }); }} className="text-muted-foreground hover:text-foreground">{l.locked ? <Lock className="size-3.5" /> : <Unlock className="size-3.5 opacity-40" />}</button>
                </div>
              </li>
            ))}
          </ul>
        </aside>

        <div ref={wrap} className="relative min-w-0 flex-1 overflow-hidden bg-[radial-gradient(var(--color-border)_1px,transparent_1px)] [background-size:16px_16px]" onMouseDown={(e) => { if (e.target === e.currentTarget) setSel(null); }}>
          {fontsReady && (
            <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 shadow-lg" style={{ width: doc.width * scale, height: doc.height * scale }}>
              <Stage ref={stage} width={doc.width * scale} height={doc.height * scale} scaleX={scale} scaleY={scale} onMouseDown={(e) => { if (e.target === e.target.getStage()) setSel(null); }}>
                <KLayer>
                  <Rect x={0} y={0} width={doc.width} height={doc.height} fill={doc.background} listening={false} />
                  {doc.layers.filter((l) => !l.hidden).map((l) => <LayerNode key={l.id} l={l} img={l.assetId ? images[l.assetId] : undefined} onSelect={() => setSel(l.id)} onChange={(p) => update(l.id, p)} />)}
                  <Transformer ref={tr} rotateEnabled keepRatio={false} anchorSize={9} borderStroke="#5145CD" anchorStroke="#5145CD" anchorCornerRadius={2}
                    enabledAnchors={layer?.type === 'text' ? ['middle-left', 'middle-right', 'top-left', 'top-right', 'bottom-left', 'bottom-right'] : undefined}
                    boundBoxFunc={(o, n) => (n.width < 10 || n.height < 10 ? o : n)} />
                </KLayer>
              </Stage>
            </div>
          )}
          <p className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 whitespace-nowrap rounded bg-card/90 px-2 py-0.5 text-[11.5px] text-muted-foreground shadow-sm">{Math.round(scale * 100)}% · arrows nudge · ⇧ for 10px</p>
        </div>

        <aside className="hidden w-[272px] shrink-0 overflow-y-auto border-l border-border bg-card p-4 scrollbar-thin lg:block">
          {!layer && (
            <div className="flex flex-col gap-4">
              <p className="t-section">Canvas</p>
              <Field label="Background colour"><Swatches value={doc.background} options={swatches} onChange={(background) => commit({ ...doc, background })} /></Field>
              <Field label="Background photo" hint="Fills the whole canvas, behind every other layer. Upload from your computer or pick an existing photo."><Button size="sm" icon={<Upload className="size-4" />} onClick={() => setPicker('background')}>{doc.layers.some((l) => l.name === 'Background photo') ? 'Change background photo' : 'Add background photo'}</Button></Field>
              <Field label="Photo inside the design"><Button size="sm" icon={<ImagePlus className="size-4" />} onClick={() => setPicker('inside')}>Add a photo</Button></Field>
              <p className="text-[12.5px] text-muted-foreground">Select a layer to edit it. The logo layer always uses the original file uploaded for this customer.</p>
            </div>
          )}
          {layer && <Props key={layer.id} l={layer} swatches={swatches} onChange={(p) => update(layer.id, p)} onDuplicate={() => add({ ...layer, x: layer.x + 20, y: layer.y + 20, name: `${layer.name} copy` })} onDelete={() => { commit({ ...doc, layers: doc.layers.filter((x) => x.id !== layer.id) }); setSel(null); }} onReplace={() => setPicker('replace')} />}
        </aside>
      </div>
      {picker && <AssetPicker customerId={data.design.customerId} title={picker === 'background' ? 'Background photo' : 'Photo'} onClose={() => setPicker(false)} onPick={(a) => {
        const mode = picker;
        setPicker(false);
        if (mode === 'replace' && layer && layer.type === 'image') { update(layer.id, { assetId: a.id }); return; }
        if (mode === 'background') {
          const full = (l: L) => { // covers at least 90% of the canvas (templates' colour blocks, even if nudged)
            const w = Math.max(0, Math.min(l.x + l.width, doc.width) - Math.max(l.x, 0));
            const h = Math.max(0, Math.min(l.y + (l.height ?? 0), doc.height) - Math.max(l.y, 0));
            return w * h >= 0.9 * doc.width * doc.height;
          };
          const bg = doc.layers.find((l) => l.name === 'Background photo' || (l.type === 'image' && full(l)));
          if (bg) {
            // Move it above any full-canvas colour block so the photo is actually visible.
            let at = 0; const rest = doc.layers.filter((l) => l.id !== bg.id);
            rest.forEach((l, i) => { if (l.type === 'rect' && full(l)) at = i + 1; });
            commit({ ...doc, layers: [...rest.slice(0, at), { ...bg, assetId: a.id, fit: 'cover' }, ...rest.slice(at)] }); setSel(bg.id); return;
          }
          // Above a full-canvas colour block (if any), below everything else.
          let at = 0;
          doc.layers.forEach((l, i) => { if (l.type === 'rect' && full(l)) at = i + 1; });
          const nl = { id: Math.random().toString(36).slice(2, 10), type: 'image', name: 'Background photo', assetId: a.id, x: 0, y: 0, width: doc.width, height: doc.height, fit: 'cover' } as L;
          commit({ ...doc, layers: [...doc.layers.slice(0, at), nl, ...doc.layers.slice(at)] }); setSel(nl.id); return;
        }
        const ratio = a.width && a.height ? a.height / a.width : 1;
        const w = doc.width * 0.5;
        add({ type: 'image', name: 'Photo', assetId: a.id, x: doc.width * 0.25, y: doc.height * 0.2, width: w, height: w * ratio, fit: 'cover' });
      }} />}
    </div>
  );
}

function ToolBtn({ icon, label, onClick }: { icon: React.ReactNode; label: string; onClick: () => void }) {
  return <button onClick={onClick} className="flex flex-col items-center gap-1 rounded-md py-2 text-[11.5px] font-semibold text-muted-foreground hover:bg-muted hover:text-foreground">{icon}{label}</button>;
}

function coverCrop(img: HTMLImageElement, w: number, h: number) {
  const r = Math.max(w / img.width, h / img.height);
  const cw = w / r; const ch = h / r;
  return { x: (img.width - cw) / 2, y: (img.height - ch) / 2, width: cw, height: ch };
}

function LayerNode({ l, img, onSelect, onChange }: { l: L; img?: HTMLImageElement; onSelect: () => void; onChange: (p: Partial<L>) => void }) {
  const common = {
    id: l.id, x: l.x, y: l.y, rotation: l.rotation ?? 0, draggable: !l.locked, listening: true, opacity: l.opacity ?? 1,
    onMouseDown: onSelect, onTap: onSelect,
    onDragEnd: (e: any) => onChange({ x: Math.round(e.target.x()), y: Math.round(e.target.y()) }),
    onTransformEnd: (e: any) => {
      const n = e.target; const sx = n.scaleX(); const sy = n.scaleY();
      n.scaleX(1); n.scaleY(1);
      if (l.type === 'text') onChange({ x: Math.round(n.x()), y: Math.round(n.y()), rotation: n.rotation(), width: Math.max(20, Math.round(l.width * sx)), fontSize: Math.abs(sy - 1) > 0.01 ? Math.max(8, Math.round(l.fontSize * sy)) : l.fontSize });
      else onChange({ x: Math.round(n.x()), y: Math.round(n.y()), rotation: n.rotation(), width: Math.max(4, Math.round(l.width * sx)), height: Math.max(4, Math.round((l.height ?? 0) * sy)) });
    },
  };
  if (l.type === 'rect') return <Rect {...common} width={l.width} height={l.height} fill={l.fill} cornerRadius={l.cornerRadius ?? 0} />;
  if (l.type === 'text') {
    const t = { text: l.text, width: l.width, fontSize: l.fontSize, fontFamily: cssFont(l.fontFamily), fontStyle: String(l.fontStyle ?? '400'), fill: l.fill, lineHeight: l.lineHeight ?? 1.2, letterSpacing: l.letterSpacing ?? 0, align: l.align ?? 'left', wrap: 'word' };
    if (l.background) {
      return (
        <Label {...common}>
          <Tag fill={l.background} cornerRadius={Math.round(l.fontSize * 0.25)} />
          <Text {...t} width={undefined} padding={l.padding ?? Math.round(l.fontSize * 0.6)} />
        </Label>
      );
    }
    return <Text {...common} {...t} />;
  }
  if (!img) return <Rect {...common} width={l.width} height={l.height} fill="#E4E8EF" />;
  if (l.type === 'logo') {
    const r = Math.min(l.width / img.width, (l.height ?? l.width) / img.height);
    return <Group {...common} width={l.width} height={l.height}><Rect width={l.width} height={l.height} fill="transparent" /><KImage image={img} width={img.width * r} height={img.height * r} /></Group>;
  }
  return <KImage {...common} image={img} width={l.width} height={l.height} crop={l.fit === 'contain' ? undefined : coverCrop(img, l.width, l.height ?? l.width)} />;
}

function Swatches({ value, options, onChange }: { value: string; options: string[]; onChange: (v: string) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {[...new Set(options)].map((c) => <button key={c} aria-label={c} onClick={() => onChange(c)} className={cx('size-6 rounded-md border', value?.toLowerCase() === c.toLowerCase() ? 'ring-2 ring-primary ring-offset-1 ring-offset-card' : 'border-border')} style={{ background: c }} />)}
      <input type="color" value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#000000'} onChange={(e) => onChange(e.target.value)} className="size-6 cursor-pointer rounded border-0 bg-transparent p-0" aria-label="Custom colour" />
    </div>
  );
}

function Props({ l, swatches, onChange, onDuplicate, onDelete, onReplace }: { l: L; swatches: string[]; onChange: (p: Partial<L>) => void; onDuplicate: () => void; onDelete: () => void; onReplace: () => void }) {
  const num = (k: string, label: string, min = 0, max = 4000, stepv = 1) => (
    <Field label={label}><Input type="number" min={min} max={max} step={stepv} value={Math.round((l[k] ?? (k === 'opacity' ? 1 : 0)) * 100) / 100} onChange={(e) => onChange({ [k]: Number(e.target.value) })} className="h-8 tabular" /></Field>
  );
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between"><p className="t-section">{l.type === 'logo' ? 'Logo' : l.type === 'text' ? 'Text' : l.type === 'rect' ? 'Shape' : 'Photo'}</p>
        <div className="flex gap-0.5"><IconButton size="sm" label="Duplicate" onClick={onDuplicate}><Copy className="size-3.5" /></IconButton><IconButton size="sm" label="Delete" onClick={onDelete}><Trash2 className="size-3.5" /></IconButton></div></div>
      {l.type === 'text' && (
        <>
          <Field label="Text"><Textarea rows={4} value={l.text} onChange={(e) => onChange({ text: e.target.value })} /></Field>
          <Field label="Typeface"><Select value={l.fontFamily} onChange={(e) => onChange({ fontFamily: e.target.value })} className="h-8">{FONTS.map((f) => <option key={f}>{f}</option>)}</Select></Field>
          <div className="grid grid-cols-2 gap-2">
            {num('fontSize', 'Size', 6, 400)}
            <Field label="Weight"><Select value={String(l.fontStyle ?? '400')} onChange={(e) => onChange({ fontStyle: e.target.value })} className="h-8">{[['400', 'Regular'], ['500', 'Medium'], ['600', 'Semibold'], ['700', 'Bold']].map(([v, n]) => <option key={v} value={v}>{n}</option>)}</Select></Field>
            {num('lineHeight', 'Line height', 0.8, 3, 0.05)}
            {num('letterSpacing', 'Spacing', -20, 40, 0.5)}
          </div>
          <Field label="Alignment"><Segmented size="xs" value={l.align ?? 'left'} onChange={(align) => onChange({ align })} items={[{ value: 'left', label: <AlignLeft className="size-3.5" /> }, { value: 'center', label: <AlignCenter className="size-3.5" /> }, { value: 'right', label: <AlignRight className="size-3.5" /> }]} /></Field>
          <Field label="Colour"><Swatches value={l.fill} options={swatches} onChange={(fill) => onChange({ fill })} /></Field>
          <Field label="Button background" hint="For calls to action."><div className="flex items-center gap-2"><Swatches value={l.background ?? ''} options={swatches.slice(0, 4)} onChange={(background) => onChange({ background })} />{l.background && <button onClick={() => onChange({ background: undefined })} className="text-[12px] text-muted-foreground hover:text-foreground">None</button>}</div></Field>
        </>
      )}
      {l.type === 'rect' && (
        <>
          <Field label="Fill"><Swatches value={l.fill} options={swatches} onChange={(fill) => onChange({ fill })} /></Field>
          <div className="grid grid-cols-2 gap-2">{num('opacity', 'Opacity', 0, 1, 0.05)}{num('cornerRadius', 'Corners', 0, 400)}</div>
        </>
      )}
      {l.type === 'image' && (
        <>
          <Button size="sm" onClick={onReplace} icon={<ImagePlus className="size-4" />}>Replace photo</Button>
          <Field label="Fit"><Segmented size="xs" value={l.fit ?? 'cover'} onChange={(fit) => onChange({ fit })} items={[{ value: 'cover', label: 'Fill frame' }, { value: 'contain', label: 'Whole image' }]} /></Field>
          {num('opacity', 'Opacity', 0, 1, 0.05)}
        </>
      )}
      {l.type === 'logo' && <p className="text-[12.5px] text-muted-foreground">The customer's original logo file. It can be moved and resized but is never redrawn.</p>}
      <div className="grid grid-cols-2 gap-2 border-t border-border pt-4">{num('x', 'X', -4000)}{num('y', 'Y', -4000)}{num('width', 'Width', 1)}{l.type !== 'text' && num('height', 'Height', 1)}{num('rotation', 'Rotation', -360, 360)}</div>
    </div>
  );
}

function AssetPicker({ customerId, title, onClose, onPick }: { customerId: string; title: string; onClose: () => void; onPick: (a: any) => void }) {
  const { data } = useApi<any>(`/assets?customerId=${customerId}&kind=GENERATED_IMAGE,IMAGE,REFERENCE`);
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const upload = async (f: File) => {
    setBusy(true); setErr(null);
    try {
      const fd = new FormData(); fd.append('customerId', customerId); fd.append('kind', 'IMAGE'); fd.append('file', f);
      const r = await api.post('/assets', fd);
      onPick(r.asset);
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} width={720} title={`Choose a ${title.toLowerCase()}`} description="Upload from your computer (JPG, PNG or WebP, up to 15 MB), or use an AI image or an earlier upload.">
      <div className="mb-3 flex items-center gap-3">
        <Button variant="primary" loading={busy} icon={<Upload className="size-4" />} onClick={() => file.current?.click()}>Upload from computer</Button>
        <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
        {err && <span className="text-[13px] text-error">{err}</span>}
      </div>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        {data?.assets?.map((a: any) => <button key={a.id} onClick={() => onPick(a)} className="overflow-hidden rounded-md border border-border hover:ring-2 hover:ring-primary"><img src={a.url} alt={a.name} className="aspect-square w-full object-cover" loading="lazy" /></button>)}
        {data && !data.assets.length && <p className="col-span-full text-[13px] text-muted-foreground">No photos yet. Upload one from your computer, or generate images in the post.</p>}
      </div>
    </Modal>
  );
}
