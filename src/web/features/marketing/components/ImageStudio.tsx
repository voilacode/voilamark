/**
 * AI image studio (drawer): structured art direction → variations → history.
 * Images never contain text or logos; those are added as editable layers in the design editor.
 */
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Sparkles, LayoutTemplate, ImagePlus, Download } from 'lucide-react';
import { api } from '../../../shared/lib/api';
import { useApi } from '../../../shared/lib/useApi';
import { Drawer, DrawerSection } from '../../../shared/ui/overlay';
import { Button, Field, Input, Segmented, Select, ErrorNote, Status, cx } from '../../../shared/ui/core';
import { timeAgo } from '../../../shared/lib/format';
import { useToast } from '../../../shared/ui/toast';

const EMPTY = { subject: '', composition: 'Subject on the right third, eye level', setting: '', lighting: 'Soft natural daylight', palette: '', textSpace: 'on the left' };
export const TEMPLATES = [
  { id: 'editorial', label: 'Editorial', hint: 'Full photo, text band' },
  { id: 'split', label: 'Split', hint: 'Brand panel + photo' },
  { id: 'minimal', label: 'Minimal', hint: 'Photo above, type below' },
  { id: 'statement', label: 'Statement', hint: 'Bold type on colour' },
];

export function ImageStudio({ open, onClose, customerId, contentId, initial, headline, onUseImage }: {
  open: boolean; onClose: () => void; customerId: string; contentId?: string; initial?: any; headline?: string; onUseImage?: (assetId: string) => void;
}) {
  const [dir, setDir] = useState({ ...EMPTY, ...(initial ?? {}) });
  const [aspect, setAspect] = useState('1:1');
  const [quality, setQuality] = useState<'low' | 'medium' | 'high'>('medium');
  const [variations, setVariations] = useState('2');
  const [provider, setProvider] = useState<'openai' | 'gemini'>('openai');
  const [ref, setRef] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [template, setTemplate] = useState('editorial');
  const { data, reload } = useApi<any>(open ? `/designs/images?customerId=${customerId}` : null);
  const { data: refs } = useApi<any>(open ? `/assets?customerId=${customerId}&kind=IMAGE,REFERENCE` : null);
  const navigate = useNavigate();
  const toast = useToast();
  const running = data?.generations?.some((g: any) => ['QUEUED', 'RUNNING'].includes(g.status));
  useEffect(() => { if (!running) return; const t = setInterval(reload, 2000); return () => clearInterval(t); }, [running, reload]);
  useEffect(() => { if (initial) setDir({ ...EMPTY, ...initial }); }, [initial]);

  const generate = async () => {
    setBusy(true); setErr(null);
    try { await api.post('/designs/images', { customerId, contentId, direction: dir, aspect, quality, variations: Number(variations), referenceAssetId: ref || undefined, provider }); reload(); }
    catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  const design = async (assetId: string) => {
    try {
      const r = await api.post('/designs', { customerId, contentId, aspect, template, imageAssetId: assetId, headline });
      navigate(`/marketing/design/${r.design.id}?customer=${customerId}`);
    } catch (e: any) { toast.error('Could not create the design', e.message); }
  };
  const set = (k: keyof typeof EMPTY) => (e: any) => setDir({ ...dir, [k]: e.target.value });

  return (
    <Drawer open={open} onClose={onClose} width={760} title="Image studio" subtitle="Art direction for a professional photograph. Text and the logo are added later as editable layers.">
      <DrawerSection title="Art direction">
        {err && <div className="mb-3"><ErrorNote>{err}</ErrorNote></div>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Subject" className="sm:col-span-2"><Input value={dir.subject} onChange={set('subject')} placeholder="An HR manager reviewing health reports with a doctor" /></Field>
          <Field label="Setting"><Input value={dir.setting} onChange={set('setting')} placeholder="Bright corporate clinic reception" /></Field>
          <Field label="Composition"><Input value={dir.composition} onChange={set('composition')} /></Field>
          <Field label="Lighting"><Input value={dir.lighting} onChange={set('lighting')} /></Field>
          <Field label="Colour palette"><Input value={dir.palette} onChange={set('palette')} placeholder="Teal accents, warm whites" /></Field>
          <Field label="Space for headline"><Input value={dir.textSpace} onChange={set('textSpace')} /></Field>
          <Field label="Reference image" hint="Optional. Guides style and composition.">
            <Select value={ref} onChange={(e) => setRef(e.target.value)}><option value="">None</option>{refs?.assets?.map((a: any) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select>
          </Field>
        </div>
        <div className="mt-4 flex flex-wrap items-end gap-4">
          <Field label="AI provider"><Segmented value={provider} onChange={setProvider} items={[{ value: 'openai', label: 'OpenAI' }, { value: 'gemini', label: 'Google Gemini' }]} /></Field>
          <Field label="Aspect ratio"><Segmented value={aspect} onChange={setAspect} items={['1:1', '4:5', '1.91:1', '9:16'].map((a) => ({ value: a, label: a }))} /></Field>
          {provider === 'openai' && <Field label="Quality"><Segmented value={quality} onChange={setQuality} items={[{ value: 'low', label: 'Draft' }, { value: 'medium', label: 'Standard' }, { value: 'high', label: 'High' }]} /></Field>}
          <Field label="Variations"><Segmented value={variations} onChange={setVariations} items={['1', '2', '3', '4'].map((v) => ({ value: v, label: v }))} /></Field>
          <Button variant="primary" className="ml-auto" loading={busy || running} disabled={dir.subject.trim().length < 5} onClick={generate} icon={<Sparkles className="size-4" />}>{running ? 'Generating…' : 'Generate'}</Button>
        </div>
      </DrawerSection>
      <DrawerSection title="Layout for designs" aside={<span className="text-[12px] text-muted-foreground">Used when you choose “Design with this”</span>}>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {TEMPLATES.map((t) => (
            <button key={t.id} onClick={() => setTemplate(t.id)} className={cx('rounded-md border px-3 py-2 text-left', template === t.id ? 'border-primary bg-soft' : 'border-border hover:bg-muted')}>
              <TemplateGlyph id={t.id} /><span className="mt-1.5 block text-[13px] font-semibold">{t.label}</span><span className="block text-[11.5px] text-muted-foreground">{t.hint}</span>
            </button>
          ))}
        </div>
      </DrawerSection>
      <DrawerSection title="Generated images">
        {!data?.generations?.length && <p className="text-[13px] text-muted-foreground">Generation history for this customer appears here.</p>}
        <div className="flex flex-col gap-5">
          {data?.generations?.map((g: any) => (
            <div key={g.id}>
              <div className="mb-2 flex flex-wrap items-center gap-2 text-[12.5px] text-muted-foreground">
                {g.status === 'SUCCEEDED' ? <Status tone="success">{g.images.length} image{g.images.length === 1 ? '' : 's'}</Status> : ['QUEUED', 'RUNNING'].includes(g.status) ? <Status tone="info">Generating</Status> : <Status tone="error">{g.status === 'BLOCKED' ? 'Blocked' : 'Failed'}</Status>}
                <span className="truncate">{g.input?.direction?.subject}</span><span>· {g.input?.provider === 'gemini' ? 'Gemini' : 'OpenAI'} · {g.input?.aspect} · {timeAgo(g.createdAt)}</span>
              </div>
              {g.error && <p className="mb-2 text-[12.5px] text-error">{g.error}</p>}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {g.images.map((im: any) => (
                  <div key={im.id} className="group relative overflow-hidden rounded-md border border-border bg-muted">
                    <img src={im.url} alt="" className="aspect-square w-full object-cover" loading="lazy" />
                    <div className="absolute inset-x-0 bottom-0 flex flex-col gap-1 bg-gradient-to-t from-black/70 to-transparent p-2 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                      <Button size="xs" variant="primary" icon={<LayoutTemplate className="size-3.5" />} onClick={() => design(im.id)}>Design with this</Button>
                      {onUseImage && <Button size="xs" icon={<ImagePlus className="size-3.5" />} onClick={() => onUseImage(im.id)}>Use as is</Button>}
                      <a href={`${im.url}?download=1`} className="text-center text-[11.5px] font-medium text-white/90 hover:underline"><Download className="mr-1 inline size-3" />Download</a>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </DrawerSection>
    </Drawer>
  );
}

function TemplateGlyph({ id }: { id: string }) {
  const c = 'fill-[var(--color-border-strong)]';
  return (
    <svg viewBox="0 0 48 32" className="h-8 w-12 rounded-sm bg-muted" aria-hidden>
      {id === 'editorial' && <><rect width="48" height="32" className="fill-[var(--color-accent)]" /><rect y="21" width="48" height="11" className="fill-[var(--color-nav)]" /><rect x="4" y="24" width="22" height="2" className="fill-white" /></>}
      {id === 'split' && <><rect width="24" height="32" className="fill-[var(--color-nav)]" /><rect x="24" width="24" height="32" className="fill-[var(--color-accent)]" /><rect x="4" y="12" width="14" height="2" className="fill-white" /></>}
      {id === 'minimal' && <><rect width="48" height="19" className="fill-[var(--color-accent)]" /><rect x="4" y="23" width="26" height="2.5" className={c} /><rect x="4" y="27" width="16" height="1.5" className={c} /></>}
      {id === 'statement' && <><rect width="48" height="32" className="fill-[var(--color-primary)]" /><rect x="5" y="12" width="34" height="3" className="fill-white" /><rect x="5" y="17" width="24" height="3" className="fill-white" /></>}
    </svg>
  );
}
