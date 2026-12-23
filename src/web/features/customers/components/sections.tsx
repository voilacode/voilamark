/**
 * Customer profile sections, shared by the enrollment wizard and the workspace page.
 * Each section saves itself and reports back with onSaved().
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Upload, Sparkles, Mail, Inbox as InboxIcon, Plus, Trash2, CheckCircle2, AlertTriangle, RefreshCw, KeyRound, Globe } from 'lucide-react';
import { api } from '../../../shared/lib/api';
import { useApi } from '../../../shared/lib/useApi';
import { useSession } from '../../../shared/lib/session';
import { Button, Field, Input, Select, Textarea, TagInput, Toggle, Status, Notice, ErrorNote, Avatar, Checkbox, cx } from '../../../shared/ui/core';
import { Modal } from '../../../shared/ui/overlay';
import { useToast } from '../../../shared/ui/toast';
import { timeAgo, fmtDate } from '../../../shared/lib/format';
import { LinkedinIcon as Linkedin, FacebookIcon as Facebook, InstagramIcon as Instagram } from '../../../shared/ui/platform-icons';

export interface CustomerDetail { customer: any; brand: any; connections: any[]; usage: { creditsUsed: number; spendUsd: number } }

export function SectionCard({ title, description, children, footer, className }: { title: string; description?: ReactNode; children: ReactNode; footer?: ReactNode; className?: string }) {
  return (
    <section className={cx('surface', className)}>
      <header className="border-b border-border px-5 py-4">
        <h2 className="t-section">{title}</h2>
        {description && <p className="mt-0.5 text-[13px] text-muted-foreground">{description}</p>}
      </header>
      <div className="px-5 py-5">{children}</div>
      {footer && <footer className="flex items-center justify-end gap-2 border-t border-border px-5 py-3">{footer}</footer>}
    </section>
  );
}

/* ---------------- Business details ---------------- */
export function BusinessSection({ detail, industries, onSaved, submitLabel = 'Save', creating }: { detail?: CustomerDetail | null; industries: string[]; onSaved: (c: any) => void; submitLabel?: string; creating?: boolean }) {
  const c = detail?.customer;
  const [f, setF] = useState({ name: c?.name ?? '', website: c?.website ?? '', industry: c?.industry ?? '', contactName: c?.contactName ?? '', contactEmail: c?.contactEmail ?? '', contactPhone: c?.contactPhone ?? '' });
  const [items, setItems] = useState<{ products: any[]; services: any[] }>({ products: detail?.brand?.products ?? [], services: detail?.brand?.services ?? [] });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: any) => setF({ ...f, [k]: e.target.value });

  const save = async () => {
    setBusy(true); setErr(null);
    try {
      const body = { ...f, website: normalizeUrl(f.website) };
      const r = creating ? await api.post('/customers', body) : await api.patch(`/customers/${c.id}`, body);
      await api.put(`/customers/${r.customer.id}/brand`, { products: items.products.filter((x) => x.name), services: items.services.filter((x) => x.name) });
      onSaved(r.customer);
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };

  return (
    <SectionCard title="Business details" description="Who the customer is and what they sell." footer={<Button variant="primary" loading={busy} onClick={save} disabled={!f.name || !f.industry}>{submitLabel}</Button>}>
      {err && <div className="mb-4"><ErrorNote>{err}</ErrorNote></div>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Company name" required><Input value={f.name} onChange={set('name')} placeholder="Sunrise Multispeciality Clinic" /></Field>
        <Field label="Industry" required>
          <Select value={f.industry} onChange={set('industry')}>
            <option value="">Choose an industry</option>
            {industries.map((i) => <option key={i}>{i}</option>)}
          </Select>
        </Field>
        <Field label="Website" hint="Used for AI brand analysis, only with the customer's permission."><Input value={f.website} onChange={set('website')} placeholder="https://" leading={<Globe className="size-3.5" />} /></Field>
        <Field label="Contact person"><Input value={f.contactName} onChange={set('contactName')} /></Field>
        <Field label="Contact email"><Input type="email" value={f.contactEmail} onChange={set('contactEmail')} /></Field>
        <Field label="Contact phone"><Input value={f.contactPhone} onChange={set('contactPhone')} /></Field>
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <ItemList label="Products" value={items.products} onChange={(products) => setItems({ ...items, products })} placeholder="e.g. Clinic management software" />
        <ItemList label="Services" value={items.services} onChange={(services) => setItems({ ...items, services })} placeholder="e.g. Annual health check-up" />
      </div>
    </SectionCard>
  );
}

function ItemList({ label, value, onChange, placeholder }: { label: string; value: Array<{ name: string; description: string }>; onChange: (v: any[]) => void; placeholder: string }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between"><span className="text-[13px] font-semibold">{label}</span><Button size="xs" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => onChange([...value, { name: '', description: '' }])}>Add</Button></div>
      {!value.length && <p className="rounded-md border border-dashed border-border px-3 py-3 text-[12.5px] text-muted-foreground">None added yet.</p>}
      {value.map((it, i) => (
        <div key={i} className="flex gap-2">
          <div className="flex flex-1 flex-col gap-1.5">
            <Input value={it.name} placeholder={placeholder} onChange={(e) => onChange(value.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
            <Input value={it.description} placeholder="One line on what it does for the buyer" onChange={(e) => onChange(value.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)))} className="text-[13px]" />
          </div>
          <button aria-label={`Remove ${it.name || 'item'}`} onClick={() => onChange(value.filter((_, j) => j !== i))} className="mt-2 inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-error"><Trash2 className="size-3.5" /></button>
        </div>
      ))}
    </div>
  );
}

const normalizeUrl = (u: string) => (!u ? '' : /^https?:\/\//i.test(u) ? u : `https://${u}`);

/* ---------------- AI website analysis ---------------- */
export function AnalysisPanel({ detail, onApplied }: { detail: CustomerDetail; onApplied: () => void }) {
  const c = detail.customer;
  const { data, reload } = useApi<any>(`/customers/${c.id}/analysis`);
  const gen = data?.generation;
  const running = gen && ['QUEUED', 'RUNNING'].includes(gen.status);
  const [confirm, setConfirm] = useState(false);
  const [ok, setOk] = useState(false);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  useEffect(() => { if (!running) return; const t = setInterval(reload, 2500); return () => clearInterval(t); }, [running, reload]);
  const draft = detail.brand?.aiDraft;

  const start = async () => {
    setBusy(true);
    try { await api.post(`/customers/${c.id}/analyze`, { confirmAuthorized: true }); setConfirm(false); reload(); }
    catch (e: any) { toast.error('Could not start the analysis', e.message); } finally { setBusy(false); }
  };
  const apply = async (fields: string[]) => {
    const patch: any = {};
    for (const k of fields) if (draft?.[k] !== undefined) patch[k] = draft[k];
    await api.put(`/customers/${c.id}/brand`, { ...patch, markReviewed: true });
    toast.success('Profile updated from the analysis');
    onApplied();
  };
  useEffect(() => { if (gen?.status === 'SUCCEEDED') onApplied(); }, [gen?.status]); // eslint-disable-line

  return (
    <SectionCard title="Brand intelligence" description="AI reads the customer's website and drafts a business profile for you to check.">
      {!c.website && <Notice>Add the customer's website in business details first.</Notice>}
      {c.website && !gen && <Button icon={<Sparkles className="size-4" />} onClick={() => setConfirm(true)}>Analyze {new URL(c.website).hostname}</Button>}
      {running && <div className="flex items-center gap-2 text-[13.5px]"><RefreshCw className="size-4 animate-spin text-primary" /> Reading the website and preparing a draft…</div>}
      {gen && ['FAILED', 'BLOCKED'].includes(gen.status) && <div className="flex flex-col gap-3"><ErrorNote>{gen.error}</ErrorNote><Button size="sm" onClick={() => setConfirm(true)}>Try again</Button></div>}
      {gen?.status === 'SUCCEEDED' && draft && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-muted-foreground">
            <Status tone={draft.confidence === 'high' ? 'success' : draft.confidence === 'medium' ? 'warning' : 'neutral'}>{draft.confidence} confidence</Status>
            Analyzed {timeAgo(detail.brand.analyzedAt)} from {detail.brand.analyzedPages?.length ?? 0} pages
            {detail.brand.reviewedAt ? <Status tone="success">Reviewed {fmtDate(detail.brand.reviewedAt)}</Status> : <Status tone="warning">Not yet reviewed</Status>}
          </div>
          <p className="text-[14px] leading-relaxed">{draft.summary}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <DraftList label="Services" items={(draft.services || []).map((s: any) => s.name)} />
            <DraftList label="Products" items={(draft.products || []).map((s: any) => s.name)} />
            <DraftList label="Buyer needs" items={draft.requirements} />
            <DraftList label="Target industries" items={draft.targetIndustries} />
          </div>
          {draft.gaps?.length > 0 && <Notice tone="warning" title="Ask the customer">{draft.gaps.join(' · ')}</Notice>}
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" size="sm" onClick={() => apply(['summary', 'products', 'services', 'differentiators', 'writingTone', 'targetIndustries', 'locations', 'jobRoles', 'requirements', 'objectives'])}>Apply all to profile</Button>
            <Button size="sm" onClick={() => apply(['summary', 'products', 'services', 'differentiators'])}>Apply business only</Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirm(true)}>Analyze again</Button>
          </div>
        </div>
      )}
      <Modal open={confirm} onClose={() => setConfirm(false)} title="Analyze the customer website" description="VoilaMark will read the homepage and up to four key pages, following the site's robots.txt rules. One AI request is charged to this customer's allowance."
        footer={<><Button onClick={() => setConfirm(false)}>Cancel</Button><Button variant="primary" disabled={!ok} loading={busy} onClick={start}>Start analysis</Button></>}>
        <Checkbox checked={ok} onChange={setOk} label="The customer has authorized us to analyze this website" />
      </Modal>
    </SectionCard>
  );
}

function DraftList({ label, items }: { label: string; items?: string[] }) {
  return (
    <div className="rounded-md border border-border p-3">
      <p className="t-overline mb-1.5 uppercase">{label}</p>
      {items?.length ? <ul className="flex flex-wrap gap-1.5">{items.slice(0, 8).map((x) => <li key={x} className="rounded bg-muted px-1.5 py-0.5 text-[12.5px]">{x}</li>)}</ul> : <p className="text-[12.5px] text-muted-foreground">Not found on the website</p>}
    </div>
  );
}

/* ---------------- Brand setup ---------------- */
const FONTS = ['Plus Jakarta Sans', 'Inter', 'DM Sans', 'Manrope', 'Source Serif 4', 'Playfair Display', 'Lora', 'Montserrat', 'Poppins', 'IBM Plex Sans'];
const STYLES = ['Clean and minimal', 'Warm and human', 'Bold and graphic', 'Editorial photography', 'Clinical and trustworthy', 'Premium and refined', 'Friendly and approachable', 'Technical and precise'];
const OBJECTIVES = ['Generate qualified enquiries', 'Build brand awareness', 'Launch a product', 'Recruit talent', 'Educate the market', 'Grow repeat business'];
const TONES = ['Clear, confident and practical', 'Warm and reassuring', 'Expert and precise', 'Friendly and conversational'];

export function BrandSection({ detail, onSaved, submitLabel = 'Save brand' }: { detail: CustomerDetail; onSaved: () => void; submitLabel?: string }) {
  const b = detail.brand ?? {};
  const cid = detail.customer.id;
  const [f, setF] = useState({ colors: (b.colors?.length ? b.colors : ['#5145CD', '#141C2C']) as string[], headingFont: b.headingFont ?? FONTS[0], bodyFont: b.bodyFont ?? FONTS[0], visualStyles: b.visualStyles ?? [], writingTone: b.writingTone ?? '', objectives: b.objectives ?? [], summary: b.summary ?? '' });
  const [logo, setLogo] = useState<{ id: string | null; url: string | null }>({ id: b.logoAssetId ?? null, url: b.logoUrl ?? null });
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);

  const upload = async (fl: File) => {
    setUploading(true); setErr(null);
    try {
      const fd = new FormData(); fd.append('customerId', cid); fd.append('kind', 'LOGO'); fd.append('file', fl);
      const r = await api.post('/assets', fd);
      setLogo({ id: r.asset.id, url: r.asset.url });
    } catch (e: any) { setErr(e.message); } finally { setUploading(false); }
  };
  const save = async () => {
    setBusy(true); setErr(null);
    try { await api.put(`/customers/${cid}/brand`, { ...f, logoAssetId: logo.id }); onSaved(); }
    catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };

  return (
    <SectionCard title="Brand setup" description="The original logo is always used as is. AI never redraws a logo." footer={<Button variant="primary" loading={busy} onClick={save}>{submitLabel}</Button>}>
      {err && <div className="mb-4"><ErrorNote>{err}</ErrorNote></div>}
      <div className="grid gap-6 lg:grid-cols-[220px_1fr]">
        <div className="flex flex-col gap-2">
          <span className="text-[13px] font-semibold">Logo</span>
          <button onClick={() => file.current?.click()} className="flex aspect-square w-full items-center justify-center rounded-lg border border-dashed border-border-strong bg-[repeating-conic-gradient(#f1f3f7_0%_25%,#fff_0%_50%)] bg-[length:16px_16px] p-4 hover:border-primary dark:bg-none">
            {logo.url ? <img src={logo.url} alt="Customer logo" className="max-h-full max-w-full object-contain" /> : <span className="flex flex-col items-center gap-1.5 text-[12.5px] text-muted-foreground"><Upload className="size-5" />{uploading ? 'Uploading…' : 'Upload PNG, SVG or JPG'}</span>}
          </button>
          <input ref={file} type="file" accept="image/png,image/jpeg,image/svg+xml,image/webp" className="hidden" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
          {logo.url && <Button size="xs" variant="ghost" onClick={() => file.current?.click()}>Replace logo</Button>}
        </div>
        <div className="flex flex-col gap-5">
          <Field label="Brand colours" hint="First colour is the primary brand colour.">
            <div className="flex flex-wrap items-center gap-2">
              {f.colors.map((c, i) => (
                <div key={i} className="group relative flex items-center gap-1.5 rounded-md border border-border py-1 pl-1 pr-2">
                  <input type="color" value={c} aria-label={`Colour ${i + 1}`} onChange={(e) => setF({ ...f, colors: f.colors.map((x, j) => (j === i ? e.target.value.toUpperCase() : x)) })} className="size-7 cursor-pointer rounded border-0 bg-transparent p-0" />
                  <span className="text-[12.5px] font-medium tabular">{c}</span>
                  {f.colors.length > 1 && <button aria-label="Remove colour" onClick={() => setF({ ...f, colors: f.colors.filter((_, j) => j !== i) })} className="text-muted-foreground opacity-0 hover:text-error group-hover:opacity-100"><Trash2 className="size-3" /></button>}
                </div>
              ))}
              {f.colors.length < 6 && <Button size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => setF({ ...f, colors: [...f.colors, '#DDE5F5'] })}>Colour</Button>}
            </div>
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Heading typeface"><Select value={f.headingFont} onChange={(e) => setF({ ...f, headingFont: e.target.value })}>{FONTS.map((x) => <option key={x}>{x}</option>)}</Select></Field>
            <Field label="Body typeface"><Select value={f.bodyFont} onChange={(e) => setF({ ...f, bodyFont: e.target.value })}>{FONTS.map((x) => <option key={x}>{x}</option>)}</Select></Field>
          </div>
          <Field label="Preferred visual styles"><TagInput value={f.visualStyles} onChange={(visualStyles) => setF({ ...f, visualStyles })} suggestions={STYLES} placeholder="Add a style" /></Field>
          <Field label="Writing tone"><Input value={f.writingTone} onChange={(e) => setF({ ...f, writingTone: e.target.value })} placeholder={TONES[0]} list="vm-tones" /><datalist id="vm-tones">{TONES.map((t) => <option key={t} value={t} />)}</datalist></Field>
          <Field label="Marketing objectives"><TagInput value={f.objectives} onChange={(objectives) => setF({ ...f, objectives })} suggestions={OBJECTIVES} placeholder="Add an objective" /></Field>
          <Field label="Business summary" hint="Used in every AI brief for this customer."><Textarea rows={4} value={f.summary} onChange={(e) => setF({ ...f, summary: e.target.value })} /></Field>
        </div>
      </div>
    </SectionCard>
  );
}

/* ---------------- Target customers ---------------- */
const SIZES = ['1–10', '11–50', '51–200', '201–1,000', '1,000+'];
export function AudienceSection({ detail, onSaved, submitLabel = 'Save audience' }: { detail: CustomerDetail; onSaved: () => void; submitLabel?: string }) {
  const b = detail.brand ?? {};
  const [f, setF] = useState({ targetIndustries: b.targetIndustries ?? [], locations: b.locations ?? [], jobRoles: b.jobRoles ?? [], companySizes: b.companySizes ?? [], requirements: b.requirements ?? [], exclusions: b.exclusions ?? [] });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    setBusy(true); setErr(null);
    try { await api.put(`/customers/${detail.customer.id}/brand`, f); onSaved(); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  const k = (key: keyof typeof f) => ({ value: f[key] as string[], onChange: (v: string[]) => setF({ ...f, [key]: v }) });
  return (
    <SectionCard title="Target customers" description="Drives content, Lead Finder searches and prospect scoring." footer={<Button variant="primary" loading={busy} onClick={save}>{submitLabel}</Button>}>
      {err && <div className="mb-4"><ErrorNote>{err}</ErrorNote></div>}
      <div className="grid gap-5 lg:grid-cols-2">
        <Field label="Target industries"><TagInput {...k('targetIndustries')} placeholder="e.g. Hospitals" /></Field>
        <Field label="Locations"><TagInput {...k('locations')} placeholder="e.g. Hyderabad" /></Field>
        <Field label="Job roles"><TagInput {...k('jobRoles')} placeholder="e.g. Hospital administrator" /></Field>
        <Field label="Company sizes">
          <div className="flex flex-wrap gap-1.5">
            {SIZES.map((s) => {
              const on = f.companySizes.includes(s);
              return <button key={s} type="button" aria-pressed={on} onClick={() => setF({ ...f, companySizes: on ? f.companySizes.filter((x: string) => x !== s) : [...f.companySizes, s] })} className={cx('h-8 rounded-md border px-3 text-[13px] font-medium', on ? 'border-primary bg-soft text-accent-foreground' : 'border-border-strong hover:bg-muted')}>{s}</button>;
            })}
          </div>
        </Field>
        <Field label="Business requirements" hint="Needs your buyers have, in their words."><TagInput {...k('requirements')} placeholder="e.g. Appointment scheduling software" /></Field>
        <Field label="Excluded audiences" hint="Never contacted or targeted."><TagInput {...k('exclusions')} placeholder="e.g. Competitors, students" /></Field>
      </div>
    </SectionCard>
  );
}

/* ---------------- Connections ---------------- */
export function ConnectionsSection({ detail, onChanged }: { detail: CustomerDetail; onChanged: () => void }) {
  const cid = detail.customer.id;
  const { data, reload } = useApi<any>(`/connections?customerId=${cid}`);
  const { user } = useSession();
  const toast = useToast();
  const byKind = (k: string) => data?.connections?.find((c: any) => c.kind === k);
  const [mailbox, setMailbox] = useState<null | 'SMTP' | 'IMAP'>(null);
  const li = byKind('LINKEDIN');

  useEffect(() => {
    const p = new URLSearchParams(window.location.search).get('linkedin');
    if (p === 'connected') toast.success('LinkedIn connected');
    if (p === 'denied') toast.error('LinkedIn connection was cancelled');
    if (p === 'error' || p === 'expired') toast.error('LinkedIn connection failed', 'Start the connection again.');
    const q = new URLSearchParams(window.location.search);
    const m = q.get('meta');
    if (m === 'connected') toast.success('Facebook connected', `${q.get('pages') ?? 0} Page(s) and ${q.get('instagram') ?? 0} Instagram account(s) available.`);
    if (m === 'denied') toast.error('Facebook connection was cancelled');
    if (m === 'error' || m === 'expired') toast.error('Facebook connection failed', 'Start the connection again.');
  }, []); // eslint-disable-line

  const connectLinkedIn = async () => {
    try { const r = await api.post('/connections/linkedin/start', { customerId: cid }); window.location.href = r.url; }
    catch (e: any) { toast.error('Cannot connect LinkedIn', e.message); }
  };
  const disconnect = async (kind: string) => { await api.del(`/connections/${kind.toLowerCase()}?customerId=${cid}`); reload(); onChanged(); };
  const test = async (kind: string) => {
    const r = await api.post(`/connections/${kind.toLowerCase()}/test`, { customerId: cid });
    if (r.ok) toast.success(`${kind} connection works`); else toast.error(`${kind} test failed`, r.error);
    reload();
  };
  const setAuthor = async (authorUrn: string) => { await api.put('/connections/linkedin/author', { customerId: cid, authorUrn }); reload(); };
  const connectMeta = async () => {
    try { const r = await api.post('/connections/meta/start', { customerId: cid }); window.location.href = r.url; }
    catch (e: any) { toast.error('Cannot connect Facebook', e.message); }
  };
  const setMetaDefault = async (kind: 'facebook' | 'instagram', id: string) => { await api.put(`/connections/${kind}/default`, { customerId: cid, id }); reload(); };
  const fb = byKind('FACEBOOK');
  const ig = byKind('INSTAGRAM');
  const metaReady = !data?.meta || data.meta.configured;

  return (
    <SectionCard title="Connected accounts" description="Publishing uses the official LinkedIn and Meta APIs. Email goes out through the agency mail server, from the customer's own email address.">
      <div className="flex flex-col divide-y divide-border rounded-lg border border-border">
        <ConnRow icon={<Linkedin className="size-4" />} iconBg="bg-[#0A66C2]" name="LinkedIn" conn={li}
          detail={li?.status === 'CONNECTED' ? `${li.account} · ${li.meta?.authors?.length ?? 1} author${(li.meta?.authors?.length ?? 1) > 1 ? 's' : ''} · token expires ${fmtDate(li.expiresAt)}` : data?.linkedin && !data.linkedin.configured ? 'LinkedIn app credentials are not configured on the server yet' : 'Publish to a personal profile, and to company pages where LinkedIn grants access'}
          actions={li?.status === 'CONNECTED' ? <><Button size="sm" onClick={connectLinkedIn}>Reconnect</Button><Button size="sm" variant="ghost" onClick={() => disconnect('LINKEDIN')}>Disconnect</Button></> : <Button size="sm" variant="primary" onClick={connectLinkedIn} disabled={data?.linkedin && !data.linkedin.configured}>Connect LinkedIn</Button>}>
          {li?.status === 'CONNECTED' && li.meta?.authors?.length > 1 && (
            <div className="mt-2 flex items-center gap-2 text-[12.5px]"><span className="text-muted-foreground">Publish as</span>
              <Select value={li.meta.defaultAuthor} onChange={(e) => setAuthor(e.target.value)} className="h-8 w-auto text-[13px]">{li.meta.authors.map((a: any) => <option key={a.urn} value={a.urn}>{a.name}{a.type === 'ORGANIZATION' ? ' (page)' : ''}</option>)}</Select>
            </div>
          )}
          {li?.status === 'CONNECTED' && !data?.linkedin?.organizationScopes && <p className="mt-1.5 text-[12px] text-muted-foreground">Company page publishing needs LinkedIn's Community Management API approval for this app.</p>}
        </ConnRow>
        <ConnRow icon={<Facebook className="size-4" />} iconBg="bg-[#1877F2]" name="Facebook Pages" conn={fb}
          detail={fb?.status === 'CONNECTED' ? `${fb.meta?.pages?.length ?? 0} Page${fb.meta?.pages?.length === 1 ? '' : 's'} · connected by ${fb.account}` : !metaReady ? 'The Meta app credentials are not configured on the server yet' : 'Publish to the Facebook Pages the customer manages (official Meta API)'}
          actions={fb && fb.status !== 'DISCONNECTED' ? <><Button size="sm" onClick={connectMeta}>Reconnect</Button><Button size="sm" variant="ghost" onClick={() => disconnect('FACEBOOK')}>Disconnect</Button></> : <Button size="sm" variant="primary" onClick={connectMeta} disabled={!metaReady}>Connect Facebook</Button>}>
          {fb?.status === 'CONNECTED' && fb.meta?.pages?.length > 1 && (
            <div className="mt-2 flex items-center gap-2 text-[12.5px]"><span className="text-muted-foreground">Default Page</span>
              <Select value={fb.meta.defaultPage} onChange={(e) => setMetaDefault('facebook', e.target.value)} className="h-8 w-auto text-[13px]">{fb.meta.pages.map((p: any) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select>
            </div>
          )}
        </ConnRow>
        <ConnRow icon={<Instagram className="size-4" />} iconBg="bg-[linear-gradient(135deg,#F58529,#DD2A7B,#8134AF)]" name="Instagram Business" conn={ig}
          detail={ig?.status === 'CONNECTED' ? `${ig.account}${ig.meta?.accounts?.length > 1 ? ` and ${ig.meta.accounts.length - 1} more` : ''} · linked to ${ig.meta?.accounts?.find((x: any) => x.id === ig.meta?.defaultAccount)?.pageName ?? 'a Facebook Page'}` : ig?.status === 'ERROR' ? 'No Instagram professional account is linked to the shared Pages' : 'Connects with the same Facebook login: the Instagram professional account must be linked to one of the customer\'s Pages'}
          actions={ig && ig.status !== 'DISCONNECTED' ? <Button size="sm" variant="ghost" onClick={() => disconnect('INSTAGRAM')}>Disconnect</Button> : <Button size="sm" onClick={connectMeta} disabled={!metaReady}>Connect with Facebook</Button>}>
          {ig?.status === 'CONNECTED' && ig.meta?.accounts?.length > 1 && (
            <div className="mt-2 flex items-center gap-2 text-[12.5px]"><span className="text-muted-foreground">Default account</span>
              <Select value={ig.meta.defaultAccount} onChange={(e) => setMetaDefault('instagram', e.target.value)} className="h-8 w-auto text-[13px]">{ig.meta.accounts.map((x: any) => <option key={x.id} value={x.id}>@{x.username}</option>)}</Select>
            </div>
          )}
        </ConnRow>
        {(['SMTP', 'IMAP'] as const).map((k) => {
          const c = byKind(k);
          return (
            <ConnRow key={k} icon={k === 'SMTP' ? <Mail className="size-4" /> : <InboxIcon className="size-4" />} iconBg="bg-[#202A3B]" name={k === 'SMTP' ? 'Sender email' : 'Reply mailbox (IMAP, optional)'} conn={c}
              detail={k === 'SMTP'
                ? (c && c.status !== 'DISCONNECTED' ? (data?.sendingAs ? `Sends as ${data.sendingAs.from}${data.sendingAs.replyTo ? ` · replies go to ${data.sendingAs.replyTo}` : ''}${data.sendingAs.viaAgency ? ' (domain not verified on the mail server, so the agency address is used)' : ''}` : `${c.account} · cannot send yet`) : 'The address campaign emails and replies are sent from. Sent through the agency mail server.')
                : (c?.status === 'CONNECTED' || c?.status === 'ERROR' ? `${c.account} · ${c.meta?.host}:${c.meta?.port} · checked ${timeAgo(c.lastCheckedAt)}` : 'Reads replies from the customer\'s mailbox so they appear in the Inbox')}
              actions={user?.role === 'CUSTOMER' ? null : c && c.status !== 'DISCONNECTED' ? <><Button size="sm" onClick={() => test(k)}>Test</Button><Button size="sm" onClick={() => setMailbox(k)}>Edit</Button><Button size="sm" variant="ghost" onClick={() => disconnect(k)}>Remove</Button></> : <Button size="sm" variant="primary" onClick={() => setMailbox(k)}>{k === 'SMTP' ? 'Add sender email' : 'Connect'}</Button>} />
          );
        })}
      </div>
      {mailbox === 'SMTP' && <SenderModal customerId={cid} existing={byKind('SMTP')} defaultName={detail.customer.name} onClose={() => setMailbox(null)} onSaved={(c) => { setMailbox(null); reload(); onChanged(); if (c.status === 'ERROR') toast.error('Sender saved, but email cannot go out yet', c.lastError); else toast.success('Sender email saved'); }} />}
      {mailbox === 'IMAP' && <MailboxModal kind="IMAP" customerId={cid} existing={byKind('IMAP')} onClose={() => setMailbox(null)} onSaved={() => { setMailbox(null); reload(); onChanged(); toast.success('Reply mailbox connected', 'The connection test passed.'); }} />}
    </SectionCard>
  );
}

function ConnRow({ icon, iconBg, name, conn, detail, actions, children }: { icon: ReactNode; iconBg: string; name: string; conn: any; detail: string; actions: ReactNode; children?: ReactNode }) {
  const st = conn?.status;
  return (
    <div className="flex flex-wrap items-start gap-3 px-4 py-3.5">
      <span className={cx('flex size-8 shrink-0 items-center justify-center rounded-md text-white', iconBg)}>{icon}</span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-[13.5px] font-semibold">{name}</p>
          {st === 'CONNECTED' && <Status tone="success">Connected</Status>}
          {st === 'EXPIRED' && <Status tone="warning">Expired</Status>}
          {st === 'ERROR' && <Status tone="error">Needs attention</Status>}
        </div>
        <p className="mt-0.5 text-[12.5px] text-muted-foreground">{detail}</p>
        {st === 'ERROR' && conn?.lastError && <p className="mt-1 flex items-center gap-1 text-[12.5px] text-error"><AlertTriangle className="size-3" />{conn.lastError}</p>}
        {children}
      </div>
      <div className="flex shrink-0 items-center gap-1.5">{actions}</div>
    </div>
  );
}

const PRESETS: Record<string, { smtp: [string, number, boolean]; imap: [string, number, boolean] }> = {
  'Google Workspace': { smtp: ['smtp.gmail.com', 465, true], imap: ['imap.gmail.com', 993, true] },
  'Microsoft 365': { smtp: ['smtp.office365.com', 587, false], imap: ['outlook.office365.com', 993, true] },
  Zoho: { smtp: ['smtp.zoho.in', 465, true], imap: ['imap.zoho.in', 993, true] },
};

function SenderModal({ customerId, existing, defaultName, onClose, onSaved }: { customerId: string; existing: any; defaultName: string; onClose: () => void; onSaved: (c: any) => void }) {
  const m = existing && existing.status !== 'DISCONNECTED' ? existing.meta ?? {} : {};
  const [f, setF] = useState({ fromEmail: m.fromEmail ?? '', fromName: m.fromName ?? defaultName, replyTo: m.replyTo ?? '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    setBusy(true); setErr(null);
    try { const r = await api.put('/connections/smtp', { customerId, ...f }); onSaved(r.connection); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  const domain = f.fromEmail.split('@')[1];
  return (
    <Modal open onClose={onClose} width={500} title="Sender email" description="Emails for this customer go out through the agency mail server, from this address."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} disabled={!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.fromEmail)} onClick={save}>Save</Button></>}>
      <div className="flex flex-col gap-4">
        {err && <ErrorNote>{err}</ErrorNote>}
        <Field label="Send from (email)"><Input type="email" value={f.fromEmail} onChange={(e) => setF({ ...f, fromEmail: e.target.value })} placeholder="hello@sunriseclinic.in" autoFocus /></Field>
        <Field label="Sender name" hint="Shown as the sender in the recipient's inbox."><Input value={f.fromName} onChange={(e) => setF({ ...f, fromName: e.target.value })} placeholder="Ravi from Sunrise Clinic" /></Field>
        <Field label="Replies go to (optional)" hint="Leave empty to receive replies at the send-from address."><Input type="email" value={f.replyTo} onChange={(e) => setF({ ...f, replyTo: e.target.value })} placeholder={f.fromEmail || 'name@company.com'} /></Field>
        <Notice tone="info" title="How it is sent">{domain ? <>If <b>{domain}</b> is verified on the agency mail server, emails come from this address. If not, they come from the agency's address with this sender name, and replies still go to {f.replyTo || f.fromEmail}.</> : 'If the domain is verified on the agency mail server, emails come from this address. If not, they come from the agency\'s address with this sender name, and replies still go to the customer.'}</Notice>
      </div>
    </Modal>
  );
}

function MailboxModal({ kind, customerId, existing, onClose, onSaved }: { kind: 'SMTP' | 'IMAP'; customerId: string; existing: any; onClose: () => void; onSaved: () => void }) {
  const m = existing?.meta ?? {};
  const [f, setF] = useState({ host: m.host ?? '', port: m.port ?? (kind === 'SMTP' ? 465 : 993), secure: m.secure ?? true, user: existing?.kind === 'IMAP' ? existing.account ?? '' : m.user ?? '', password: '', fromEmail: m.fromEmail ?? '', fromName: m.fromName ?? '', mailbox: m.mailbox ?? 'INBOX' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const preset = (p: string) => { const v = PRESETS[p][kind === 'SMTP' ? 'smtp' : 'imap']; setF({ ...f, host: v[0], port: v[1], secure: v[2] }); };
  const save = async () => {
    setBusy(true); setErr(null);
    try {
      const body: any = { customerId, host: f.host, port: Number(f.port), secure: f.secure, user: f.user, ...(f.password ? { password: f.password } : {}) };
      if (kind === 'SMTP') { body.fromEmail = f.fromEmail || f.user; body.fromName = f.fromName; } else body.mailbox = f.mailbox;
      await api.put(`/connections/${kind.toLowerCase()}`, body);
      onSaved();
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} width={520} title={kind === 'SMTP' ? 'Sending mailbox' : 'Reply mailbox'} description="The connection is tested before it is saved. The password is encrypted and never shown again."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} onClick={save} icon={<KeyRound className="size-4" />}>Test and save</Button></>}>
      <div className="flex flex-col gap-4">
        {err && <ErrorNote>{err}</ErrorNote>}
        <div className="flex flex-wrap gap-1.5">{Object.keys(PRESETS).map((p) => <Button key={p} size="xs" variant="subtle" onClick={() => preset(p)}>{p}</Button>)}</div>
        <div className="grid grid-cols-[1fr_96px] gap-3">
          <Field label="Server"><Input value={f.host} onChange={(e) => setF({ ...f, host: e.target.value })} placeholder={kind === 'SMTP' ? 'smtp.example.com' : 'imap.example.com'} /></Field>
          <Field label="Port"><Input type="number" value={f.port} onChange={(e) => setF({ ...f, port: Number(e.target.value) })} /></Field>
        </div>
        <div className="flex items-center gap-2.5"><Toggle checked={f.secure} onChange={(secure) => setF({ ...f, secure })} label="Use SSL/TLS" /><span className="text-[13px]">Use SSL/TLS from the start (ports 465 and 993)</span></div>
        <Field label="Username"><Input value={f.user} onChange={(e) => setF({ ...f, user: e.target.value })} autoComplete="off" /></Field>
        <Field label="Password or app password" hint={existing ? 'Leave empty to keep the saved password.' : 'Google and Microsoft accounts need an app password.'}><Input type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} autoComplete="new-password" /></Field>
        {kind === 'SMTP' ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="From name"><Input value={f.fromName} onChange={(e) => setF({ ...f, fromName: e.target.value })} placeholder="Ravi from Sunrise" /></Field>
            <Field label="From address"><Input type="email" value={f.fromEmail} onChange={(e) => setF({ ...f, fromEmail: e.target.value })} placeholder={f.user || 'name@company.com'} /></Field>
          </div>
        ) : <Field label="Folder"><Input value={f.mailbox} onChange={(e) => setF({ ...f, mailbox: e.target.value })} /></Field>}
      </div>
    </Modal>
  );
}

/* ---------------- Services, limits, team and logins ---------------- */
const SERVICES: Array<[string, string, string]> = [
  ['content', 'Content creation', 'AI-assisted posts, images and videos'],
  ['publishing', 'LinkedIn publishing', 'Approved posts published on schedule'],
  ['forms', 'Enquiry forms', 'Branded public forms on every campaign'],
  ['discovery', 'Prospect discovery', 'Lead Finder searches and verification'],
  ['campaigns', 'Email campaigns', 'Approved outreach from the customer mailbox'],
];

export function ServicesSection({ detail, onSaved, submitLabel = 'Save services' }: { detail: CustomerDetail; onSaved: () => void; submitLabel?: string }) {
  const c = detail.customer;
  const { user } = useSession();
  const admin = user?.role === 'SUPER_ADMIN';
  const [svc, setSvc] = useState<Record<string, boolean>>(c.services ?? {});
  const [lim, setLim] = useState({ monthlyCredits: c.monthlyCredits ?? 0, monthlyAiBudgetUsd: c.monthlyAiBudgetUsd ?? 0, monthlySearchLimit: c.monthlySearchLimit ?? 0, monthlyEmailLimit: c.monthlyEmailLimit ?? 0, monthlyPostLimit: c.monthlyPostLimit ?? 0 });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    setBusy(true); setErr(null);
    try { await api.put(`/customers/${c.id}/limits`, { services: svc, ...lim }); onSaved(); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  const num = (k: keyof typeof lim, label: string, hint: string) => (
    <Field label={label} hint={hint}><Input type="number" min={0} value={lim[k]} disabled={!admin} onChange={(e) => setLim({ ...lim, [k]: Math.max(0, Number(e.target.value)) })} className="tabular" /></Field>
  );
  return (
    <SectionCard title="Services and monthly limits" description={admin ? 'Every paid operation is checked against these limits before it runs.' : 'Only a Super Admin can change services and limits.'}
      footer={admin ? <Button variant="primary" loading={busy} onClick={save}>{submitLabel}</Button> : undefined}>
      {err && <div className="mb-4"><ErrorNote>{err}</ErrorNote></div>}
      <div className="flex flex-col divide-y divide-border rounded-lg border border-border">
        {SERVICES.map(([k, n, d]) => (
          <div key={k} className="flex items-center gap-3 px-4 py-3">
            <div className="flex-1"><p className="text-[13.5px] font-semibold">{n}</p><p className="text-[12.5px] text-muted-foreground">{d}</p></div>
            <Toggle checked={!!svc[k]} onChange={(v) => setSvc({ ...svc, [k]: v })} label={n} disabled={!admin} />
          </div>
        ))}
      </div>
      <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {num('monthlyCredits', 'Credits per month', 'Content, image, video and search credits')}
        {num('monthlyAiBudgetUsd', 'AI budget (USD per month)', 'Hard ceiling on provider spend')}
        {num('monthlyPostLimit', 'Posts per month', 'Scheduled or published')}
        {num('monthlySearchLimit', 'Discovery searches per month', 'Each provider query counts as one')}
        {num('monthlyEmailLimit', 'Outbound emails per month', 'Campaign emails and follow-ups')}
      </div>
      <p className="mt-4 text-[12.5px] text-muted-foreground">This month: {detail.usage.creditsUsed} credits used · {detail.usage.spendUsd.toLocaleString('en-US', { style: 'currency', currency: 'USD' })} provider spend recorded.</p>
    </SectionCard>
  );
}

export function TeamSection({ detail, onSaved }: { detail: CustomerDetail; onSaved: () => void }) {
  const c = detail.customer;
  const { user } = useSession();
  const admin = user?.role === 'SUPER_ADMIN';
  const { data: staff } = useApi<any>(admin ? '/team' : null);
  const [members, setMembers] = useState<Array<{ userId: string; isLead: boolean }>>((c.team ?? []).map((t: any) => ({ userId: t.id, isLead: t.isLead })));
  const [login, setLogin] = useState({ name: c.contactName ?? '', email: c.contactEmail ?? '', password: '' });
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const toast = useToast();
  const employees = (staff?.users ?? []).filter((u: any) => u.isActive);

  const saveTeam = async () => {
    setBusy('team'); setErr(null);
    try { await api.put(`/customers/${c.id}/team`, { members }); toast.success('Team assignment saved'); onSaved(); } catch (e: any) { setErr(e.message); } finally { setBusy(null); }
  };
  const createLogin = async () => {
    setBusy('login'); setErr(null);
    try { await api.post(`/customers/${c.id}/logins`, login); toast.success('Customer login created', `${login.email} can now sign in.`); setLogin({ name: '', email: '', password: '' }); onSaved(); } catch (e: any) { setErr(e.message); } finally { setBusy(null); }
  };
  const toggleLogin = async (u: any) => { await api.patch(`/customers/${c.id}/logins/${u.id}`, { isActive: !u.isActive }); onSaved(); };

  return (
    <SectionCard title="Team and customer logins" description="Assigned employees work on this customer. Customer logins see only this workspace.">
      {err && <div className="mb-4"><ErrorNote>{err}</ErrorNote></div>}
      <div className="grid gap-8 lg:grid-cols-2">
        <div>
          <p className="mb-2 text-[13px] font-semibold">Assigned employees</p>
          {!admin && <ul className="flex flex-col gap-2">{(c.team ?? []).map((t: any) => <li key={t.id} className="flex items-center gap-2 text-[13.5px]"><Avatar name={t.name} size={24} />{t.name}{t.isLead && <Status tone="primary" dot={false}>Lead</Status>}</li>)}</ul>}
          {admin && (
            <>
              <div className="flex flex-col divide-y divide-border rounded-lg border border-border">
                {employees.map((u: any) => {
                  const m = members.find((x) => x.userId === u.id);
                  return (
                    <div key={u.id} className="flex items-center gap-3 px-3 py-2.5">
                      <Checkbox checked={!!m} onChange={(on) => setMembers(on ? [...members, { userId: u.id, isLead: !members.length }] : members.filter((x) => x.userId !== u.id))} label={<span className="flex items-center gap-2"><Avatar name={u.name} size={22} />{u.name}</span>} />
                      <span className="ml-auto text-[12px] text-muted-foreground">{u.role === 'SUPER_ADMIN' ? 'Admin' : 'Employee'}</span>
                      {m && <button onClick={() => setMembers(members.map((x) => ({ ...x, isLead: x.userId === u.id })))} className={cx('rounded px-1.5 py-0.5 text-[11.5px] font-semibold', m.isLead ? 'bg-soft text-accent-foreground' : 'text-muted-foreground hover:bg-muted')}>{m.isLead ? 'Lead' : 'Make lead'}</button>}
                    </div>
                  );
                })}
              </div>
              <Button className="mt-3" size="sm" loading={busy === 'team'} onClick={saveTeam} disabled={!members.length}>Save assignment</Button>
            </>
          )}
        </div>
        <div>
          <p className="mb-2 text-[13px] font-semibold">Customer logins</p>
          <ul className="mb-3 flex flex-col gap-2">
            {(c.logins ?? []).map((u: any) => (
              <li key={u.id} className="flex items-center gap-2.5 rounded-md border border-border px-3 py-2 text-[13px]">
                <Avatar name={u.name} size={24} />
                <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{u.name}</span><span className="block truncate text-muted-foreground">{u.email} · {u.lastLoginAt ? `signed in ${timeAgo(u.lastLoginAt)}` : 'never signed in'}</span></span>
                {u.isActive ? <Status tone="success">Active</Status> : <Status tone="neutral">Disabled</Status>}
                {admin && <Button size="xs" variant="ghost" onClick={() => toggleLogin(u)}>{u.isActive ? 'Disable' : 'Enable'}</Button>}
              </li>
            ))}
            {!c.logins?.length && <li className="rounded-md border border-dashed border-border px-3 py-3 text-[12.5px] text-muted-foreground">No customer login yet.</li>}
          </ul>
          {admin && (
            <div className="flex flex-col gap-3 rounded-lg bg-muted/50 p-3.5">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Name"><Input value={login.name} onChange={(e) => setLogin({ ...login, name: e.target.value })} /></Field>
                <Field label="Email"><Input type="email" value={login.email} onChange={(e) => setLogin({ ...login, email: e.target.value })} /></Field>
              </div>
              <Field label="Temporary password" hint="At least 10 characters. Share it securely; they can change it after signing in."><Input type="text" value={login.password} onChange={(e) => setLogin({ ...login, password: e.target.value })} autoComplete="off" /></Field>
              <Button size="sm" variant="primary" className="self-start" loading={busy === 'login'} disabled={!login.email || login.password.length < 10} onClick={createLogin} icon={<CheckCircle2 className="size-4" />}>Create login</Button>
            </div>
          )}
        </div>
      </div>
    </SectionCard>
  );
}
