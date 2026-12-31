/**
 * "What would you like to create?" — choose a format, describe the objective, compare three AI
 * concepts side by side as real LinkedIn previews, and turn one into a draft.
 */
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FileText, GalleryHorizontalEnd, Tag, Megaphone, GraduationCap, BadgePercent, Clapperboard, PenTool, Sparkles, ArrowLeft, Check, PenLine } from 'lucide-react';
import { api } from '../../../shared/lib/api';
import { useApi } from '../../../shared/lib/useApi';
import { Button, Field, Input, Select, Textarea, TagInput, ErrorNote, Notice, Segmented, cx } from '../../../shared/ui/core';
import { LinkedInPreview } from '../../../shared/ui/LinkedInPreview';
import { Skeleton } from '../../../shared/ui/skeleton';
import { withCtaLink } from './cta';
import type { CustomerLite } from '../../../shared/layout/scope';

export const FORMATS = [
  { type: 'LINKEDIN_POST', label: 'LinkedIn post', hint: 'A single idea, told well', icon: FileText },
  { type: 'CAROUSEL', label: 'Carousel', hint: 'Five to seven swipeable slides', icon: GalleryHorizontalEnd },
  { type: 'PRODUCT_PROMOTION', label: 'Product promotion', hint: 'A product and its benefit', icon: Tag },
  { type: 'ANNOUNCEMENT', label: 'Business announcement', hint: 'News, launches, milestones', icon: Megaphone },
  { type: 'EDUCATIONAL', label: 'Educational content', hint: 'Teach one useful thing', icon: GraduationCap },
  { type: 'ADVERTISEMENT', label: 'Advertisement', hint: 'One offer, one action', icon: BadgePercent },
  { type: 'VIDEO', label: 'Marketing video', hint: 'Script, scenes, subtitles', icon: Clapperboard },
  { type: 'CUSTOM', label: 'Custom design', hint: 'Start from a layout', icon: PenTool },
] as const;

export function CreatePanel({ customer, onClose }: { customer: CustomerLite; onClose?: () => void }) {
  const navigate = useNavigate();
  const [type, setType] = useState<string | null>(null);
  const [objective, setObjective] = useState('');
  const [cta, setCta] = useState('Request a free consultation');
  const [formId, setFormId] = useState('');
  const [count, setCount] = useState<'1' | '3'>('3');
  const [aspect, setAspect] = useState('1:1');
  const [seconds, setSeconds] = useState(20);
  const [genId, setGenId] = useState<string | null>(null);
  const [mode, setMode] = useState<'ai' | 'manual'>('ai');
  const [manual, setManual] = useState({ title: '', caption: '', hashtags: [] as string[] });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const { data: forms } = useApi<any>(`/forms?customerId=${customer.id}`);
  const { data: gen, reload } = useApi<any>(genId ? `/content/generations/${genId}` : null);
  const activeForms: any[] = forms?.forms?.filter((f: any) => f.isActive) ?? [];
  const form = activeForms.find((f) => f.id === formId);
  const linked = (caption: string, words = cta) => (form ? withCtaLink(caption, words, form.url) : caption);
  // Start with a form chosen, so the call to action has somewhere to go.
  useEffect(() => { const first = forms?.forms?.find((f: any) => f.isActive); if (first) setFormId((v) => v || first.id); }, [forms]);
  const g = gen?.generation;
  const pending = g && ['QUEUED', 'RUNNING'].includes(g.status);
  useEffect(() => { if (!pending) return; const t = setInterval(reload, 1500); return () => clearInterval(t); }, [pending, reload]);

  const start = async () => {
    setBusy(true); setErr(null);
    try {
      if (type === 'VIDEO') {
        const r = await api.post('/videos', { customerId: customer.id, objective, seconds, aspect });
        navigate(`/marketing/video/${r.video.id}?customer=${customer.id}`);
        return;
      }
      if (type === 'CUSTOM') {
        const c = await api.post('/content', { customerId: customer.id, type: 'CUSTOM', title: objective.slice(0, 80) || 'Custom design', caption: '' });
        const d = await api.post('/designs', { customerId: customer.id, contentId: c.content.id, aspect, template: 'editorial', headline: objective.slice(0, 90) });
        navigate(`/marketing/design/${d.design.id}?customer=${customer.id}`);
        return;
      }
      const r = await api.post('/content/generate', { customerId: customer.id, type, objective, cta: cta || undefined, formId: formId || undefined, count: Number(count) });
      setGenId(r.generation.id);
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };

  /** Write it yourself: a normal draft, no AI involved. */
  const createManual = async () => {
    setBusy(true); setErr(null);
    try {
      const caption = linked(manual.caption.trim());
      const r = await api.post('/content', { customerId: customer.id, type, title: manual.title.trim() || caption.split('\n')[0].slice(0, 80) || 'Untitled post', caption });
      await api.patch(`/content/${r.content.id}`, { hashtags: manual.hashtags, cta: cta || null, formId: formId || null });
      navigate(`/marketing/post/${r.content.id}?customer=${customer.id}`);
    } catch (e: any) { setErr(e.message); setBusy(false); }
  };

  const choose = async (index: number) => {
    setBusy(true);
    try {
      const r = await api.post('/content/from-concept', { generationId: genId, index });
      const made = r.content;
      const caption = linked(made.caption, made.cta || cta);
      if (caption !== made.caption || (form && made.formId !== form.id)) await api.patch(`/content/${made.id}`, { caption, formId: formId || null });
      navigate(`/marketing/post/${r.content.id}?customer=${customer.id}`);
    } catch (e: any) { setErr(e.message); setBusy(false); }
  };

  if (!type) {
    return (
      <div>
        <h2 className="t-display">What would you like to create?</h2>
        <p className="mt-1 text-[14px] text-muted-foreground">For {customer.name}. Concepts use its brand profile, products, services and audience.</p>
        <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">
          {FORMATS.map((f) => (
            <button key={f.type} onClick={() => setType(f.type)} className="group flex flex-col items-start gap-3 rounded-lg border border-border bg-card p-4 text-left transition-[border-color,box-shadow] hover:border-primary/50 hover:shadow-md">
              <span className="flex size-9 items-center justify-center rounded-md bg-soft text-primary transition-colors group-hover:bg-primary group-hover:text-primary-foreground"><f.icon className="size-[18px]" /></span>
              <span><span className="block text-[14px] font-semibold">{f.label}</span><span className="block text-[12.5px] text-muted-foreground">{f.hint}</span></span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  const fmt = FORMATS.find((f) => f.type === type)!;
  const concepts = g?.output?.concepts ?? [];

  return (
    <div>
      <button onClick={() => { setType(null); setGenId(null); }} className="mb-3 inline-flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground hover:text-foreground"><ArrowLeft className="size-3.5" /> All formats</button>
      <div className="grid gap-6 xl:grid-cols-[360px_minmax(0,1fr)]">
        <div className="surface flex flex-col gap-4 self-start p-5">
          <div className="flex items-center gap-2.5"><span className="flex size-8 items-center justify-center rounded-md bg-soft text-primary"><fmt.icon className="size-4" /></span><p className="t-section">{fmt.label}</p></div>
          {err && <ErrorNote>{err}</ErrorNote>}
          {type !== 'VIDEO' && type !== 'CUSTOM' && <Segmented value={mode} onChange={setMode} items={[{ value: 'ai', label: 'Write with AI' }, { value: 'manual', label: 'Write it myself' }]} />}
          {mode === 'manual' && type !== 'VIDEO' && type !== 'CUSTOM' ? (
            <>
              <Field label="Internal title" hint="For your team; not published."><Input value={manual.title} onChange={(e) => setManual({ ...manual, title: e.target.value })} placeholder="March check-ups announcement" /></Field>
              <Field label="Post text" aside={<span className={cx('text-[12px] tabular', manual.caption.length > 2800 ? 'text-error' : 'text-muted-foreground')}>{manual.caption.length} / 3,000</span>} hint="The first two lines show before “…more”.">
                <Textarea rows={9} value={manual.caption} onChange={(e) => setManual({ ...manual, caption: e.target.value })} placeholder="Write the LinkedIn post exactly as it should appear." />
              </Field>
              <Field label="Hashtags"><TagInput value={manual.hashtags} onChange={(hashtags) => setManual({ ...manual, hashtags: hashtags.map((h) => h.replace(/^#/, '').replace(/\s+/g, '')) })} max={12} hashtags placeholder="#Hyderabad, #Hospitals, #Doctors" /></Field>
              <Field label="Call to action"><Input value={cta} onChange={(e) => setCta(e.target.value)} /></Field>
              <Field label="Enquiry form" hint={activeForms.length ? 'The call to action links to this form.' : 'No form yet. Create one in the Enquiry forms tab to get a link.'}>
                <Select value={formId} onChange={(e) => setFormId(e.target.value)}>
                  <option value="">No form</option>
                  {activeForms.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                </Select>
              </Field>
              <Button variant="primary" loading={busy} disabled={manual.caption.trim().length < 2 || linked(manual.caption.trim()).length > 3000} onClick={createManual} icon={<PenLine className="size-4" />}>Create post</Button>
              <p className="text-[12.5px] text-muted-foreground">Next you can add images or a video, then send it for approval.</p>
            </>
          ) : (<>
          <Field label={type === 'CUSTOM' ? 'Headline for the design' : 'What should this achieve?'} hint={type === 'CUSTOM' ? undefined : 'Describe the message, offer or moment. Be specific.'}>
            <Textarea rows={4} value={objective} onChange={(e) => setObjective(e.target.value)} placeholder={type === 'VIDEO' ? 'Show clinic owners how online booking shortens waiting rooms.' : 'Invite HR managers in Hyderabad to book annual employee health check-ups before March.'} />
          </Field>
          {type !== 'VIDEO' && type !== 'CUSTOM' && (
            <>
              <Field label="Call to action"><Input value={cta} onChange={(e) => setCta(e.target.value)} /></Field>
              <Field label="Enquiry form" hint={activeForms.length ? 'The call to action links to this form.' : 'No form yet. Create one in the Enquiry forms tab to get a link.'}>
                <Select value={formId} onChange={(e) => setFormId(e.target.value)}>
                  <option value="">No form</option>
                  {activeForms.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                </Select>
              </Field>
              <Field label="Concepts"><Segmented value={count} onChange={setCount} items={[{ value: '3', label: 'Three distinct angles' }, { value: '1', label: 'One' }]} /></Field>
            </>
          )}
          {(type === 'VIDEO' || type === 'CUSTOM') && (
            <Field label="Format"><Segmented value={aspect} onChange={setAspect} items={(type === 'VIDEO' ? ['1:1', '4:5', '9:16', '16:9'] : ['1:1', '4:5', '1.91:1', '9:16']).map((a) => ({ value: a, label: a }))} /></Field>
          )}
          {type === 'VIDEO' && <Field label="Length"><Segmented value={String(seconds)} onChange={(v) => setSeconds(Number(v))} items={[{ value: '15', label: '15 s' }, { value: '20', label: '20 s' }, { value: '30', label: '30 s' }]} /></Field>}
          <Button variant="primary" loading={busy || pending} disabled={objective.trim().length < 3} onClick={start} icon={<Sparkles className="size-4" />}>
            {type === 'VIDEO' ? 'Write script and storyboard' : type === 'CUSTOM' ? 'Open the editor' : pending ? 'Writing concepts…' : genId ? 'Write new concepts' : 'Write concepts'}
          </Button>
          </>)}
        </div>

        <div className="min-w-0">
          {mode === 'manual' && type !== 'VIDEO' && type !== 'CUSTOM' && <div className="mx-auto max-w-[555px]"><p className="t-label mb-2">Preview</p><LinkedInPreview author={customer.name} authorSub={customer.industry} avatarUrl={customer.logoUrl} caption={linked(manual.caption || 'Your post text appears here as it will on LinkedIn.')} hashtags={manual.hashtags} mediaPlaceholder="Add images or a video after creating the post" /></div>}
          {mode === 'ai' && !genId && type !== 'VIDEO' && type !== 'CUSTOM' && <Notice title="How this works">VoilaMark drafts {count === '3' ? 'three concepts with different angles' : 'one concept'} from the brief and the customer's brand profile. Pick one to edit; nothing is published without the customer's approval.</Notice>}
          {pending && <div className="grid gap-4 lg:grid-cols-3">{[0, 1, 2].slice(0, Number(count)).map((i) => <div key={i} className="surface flex flex-col gap-3 p-4"><Skeleton className="h-9 w-40" /><Skeleton className="h-24 w-full" /><Skeleton className="aspect-[1.6] w-full" /></div>)}</div>}
          {g && ['FAILED', 'BLOCKED'].includes(g.status) && <ErrorNote>{g.error}</ErrorNote>}
          {concepts.length > 0 && (
            <div className={cx('grid gap-4', concepts.length > 1 && 'lg:grid-cols-3')}>
              {concepts.map((c: any, i: number) => (
                <div key={i} className="flex min-w-0 flex-col gap-2.5">
                  <div className="flex items-center justify-between"><p className="text-[12.5px] font-semibold text-muted-foreground">Concept {i + 1} · {c.angle}</p></div>
                  <LinkedInPreview compact author={customer.name} authorSub={customer.industry} avatarUrl={customer.logoUrl} caption={linked(c.caption, c.cta || cta)} hashtags={c.hashtags} mediaPlaceholder={`Visual: ${c.visual.subject}`} />
                  <Button variant="secondary" loading={busy} onClick={() => choose(i)} icon={<Check className="size-4" />}>Use this concept</Button>
                </div>
              ))}
            </div>
          )}
          {onClose && null}
        </div>
      </div>
    </div>
  );
}
