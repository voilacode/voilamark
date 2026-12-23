/**
 * Settings sections: account, team, integrations and AI (provider approval and budgets),
 * usage and credits, audit log and background jobs.
 */
import { useEffect, useState } from 'react';
import { CheckCircle2, XCircle, MinusCircle, Plus, RefreshCw, RotateCcw, Ban, KeyRound } from 'lucide-react';
import { useApi } from '../lib/useApi';
import { api } from '../lib/api';
import { useSession } from '../lib/session';
import { Avatar, Button, Empty, ErrorNote, Field, Input, Notice, Status, Toggle, Select, cx } from '../ui/core';
import { Modal } from '../ui/overlay';
import { DataTable, type Column } from '../ui/table';
import { RowsSkeleton } from '../ui/skeleton';
import { useToast } from '../ui/toast';
import { fmtDate, fmtUsd, timeAgo } from '../lib/format';

function Card({ title, description, children, action }: { title: string; description?: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="surface">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-5 py-4"><div><h2 className="t-section">{title}</h2>{description && <p className="mt-0.5 text-[13px] text-muted-foreground">{description}</p>}</div>{action}</header>
      <div className="px-5 py-5">{children}</div>
    </section>
  );
}

export function AccountSettings() {
  const { user, refresh } = useSession();
  const [p, setP] = useState({ name: user?.name ?? '', phone: user?.phone ?? '' });
  const [pw, setPw] = useState({ current: '', next: '' });
  const [err, setErr] = useState<string | null>(null);
  const toast = useToast();
  return (
    <div className="flex flex-col gap-5">
      <Card title="Profile" description={user?.email}>
        <div className="grid max-w-xl gap-3 sm:grid-cols-2">
          <Field label="Name"><Input value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} /></Field>
          <Field label="Phone"><Input value={p.phone} onChange={(e) => setP({ ...p, phone: e.target.value })} /></Field>
        </div>
        <Button className="mt-4" onClick={async () => { await api.patch('/auth/me', p); await refresh(); toast.success('Profile saved'); }}>Save profile</Button>
      </Card>
      <Card title="Password" description="Changing it signs you out of every other device.">
        {err && <div className="mb-3 max-w-xl"><ErrorNote>{err}</ErrorNote></div>}
        <div className="grid max-w-xl gap-3 sm:grid-cols-2">
          <Field label="Current password"><Input type="password" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} /></Field>
          <Field label="New password" hint="At least 10 characters."><Input type="password" autoComplete="new-password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} /></Field>
        </div>
        <Button className="mt-4" icon={<KeyRound className="size-4" />} disabled={!pw.current || pw.next.length < 10} onClick={async () => { setErr(null); try { await api.post('/auth/password', pw); setPw({ current: '', next: '' }); toast.success('Password changed', 'Other sessions were signed out.'); } catch (e: any) { setErr(e.message); } }}>Change password</Button>
      </Card>
    </div>
  );
}

export function TeamSettings() {
  const { data, reload } = useApi<any>('/team');
  const { user } = useSession();
  const admin = user?.role === 'SUPER_ADMIN';
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState({ name: '', email: '', password: '', role: 'EMPLOYEE' });
  const [err, setErr] = useState<string | null>(null);
  const toast = useToast();
  const cols: Column<any>[] = [
    { key: 'n', header: 'Name', cell: (u) => <span className="flex items-center gap-2.5"><Avatar name={u.name} size={28} /><span><span className="block font-semibold">{u.name}</span><span className="block text-[12.5px] text-muted-foreground">{u.email}</span></span></span> },
    { key: 'r', header: 'Role', cell: (u) => <span className="text-muted-foreground">{u.role === 'SUPER_ADMIN' ? 'Super Admin' : 'Employee'}</span> },
    { key: 'c', header: 'Customers', hideBelow: 'md', cell: (u) => <span className="line-clamp-1 max-w-[320px] text-[12.5px] text-muted-foreground">{u.customers.map((c: any) => c.name + (c.isLead ? ' (lead)' : '')).join(', ') || '—'}</span> },
    { key: 'l', header: 'Last sign-in', hideBelow: 'lg', cell: (u) => <span className="text-muted-foreground">{u.lastLoginAt ? timeAgo(u.lastLoginAt) : 'Never'}</span> },
    { key: 's', header: 'Status', cell: (u) => u.isActive ? <Status tone="success">Active</Status> : <Status>Deactivated</Status> },
    ...(admin ? [{ key: 'a', header: '', align: 'right' as const, cell: (u: any) => u.id !== user?.id && <Button size="xs" variant="ghost" onClick={async () => { await api.patch(`/team/${u.id}`, { isActive: !u.isActive }); reload(); toast.success(u.isActive ? 'Deactivated and signed out' : 'Reactivated'); }}>{u.isActive ? 'Deactivate' : 'Reactivate'}</Button> }] : []),
  ];
  return (
    <>
      <Card title="Voilacode team" description="Employees see and manage only the customers assigned to them. Assignments are made on each customer's Team tab." action={admin && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setAdding(true)}>Add team member</Button>}>
        {!data ? <RowsSkeleton /> : <div className="-mx-5 -my-5"><DataTable rows={data.users} columns={cols} /></div>}
      </Card>
      <Modal open={adding} onClose={() => setAdding(false)} title="Add a team member" footer={<><Button onClick={() => setAdding(false)}>Cancel</Button><Button variant="primary" disabled={!f.name || !f.email || f.password.length < 10} onClick={async () => { setErr(null); try { await api.post('/team', f); setAdding(false); setF({ name: '', email: '', password: '', role: 'EMPLOYEE' }); reload(); toast.success('Team member added'); } catch (e: any) { setErr(e.message); } }}>Add</Button></>}>
        <div className="flex flex-col gap-3">
          {err && <ErrorNote>{err}</ErrorNote>}
          <Field label="Name"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="Work email"><Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
          <Field label="Temporary password" hint="At least 10 characters. Ask them to change it after signing in."><Input value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} autoComplete="off" /></Field>
          <Field label="Role"><Select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}><option value="EMPLOYEE">Employee</option><option value="SUPER_ADMIN">Super Admin</option></Select></Field>
        </div>
      </Modal>
    </>
  );
}

export function IntegrationSettings() {
  const { data, reload } = useApi<any>('/admin/integrations');
  const { data: settings, reload: reloadSettings } = useApi<any>('/admin/settings');
  const [prov, setProv] = useState<any>(null);
  const [models, setModels] = useState<any>(null);
  const toast = useToast();
  useEffect(() => { if (data) setProv(data.providers); }, [data]);
  const saveProviders = async () => { try { await api.put('/admin/providers', prov); toast.success('Provider approvals saved'); reload(); } catch (e: any) { toast.error('Not saved', e.message); } };
  const checkModels = async () => { try { setModels(await api.get('/admin/models')); } catch (e: any) { toast.error('Could not list models', e.message); } };
  if (!data || !prov) return <RowsSkeleton />;
  const Icon = (i: any) => (i.configured && i.approved ? <CheckCircle2 className="size-4 text-success" /> : i.configured ? <MinusCircle className="size-4 text-warning" /> : <XCircle className="size-4 text-muted-foreground" />);
  return (
    <div className="flex flex-col gap-5">
      {data.mode === 'mock' && <Notice tone="warning" title="Test mode">Providers are simulated (VM_PROVIDER_MODE=mock). Outputs are marked “Test mode”. Production always runs live.</Notice>}
      <Card title="Paid providers" description="Nothing paid runs until a provider is approved here with a monthly budget. Each call is metered and checked against this budget and the customer's own limits.">
        <div className="divide-y divide-border rounded-lg border border-border">
          {(['openai', 'gemini', 'serper', 'pexels', 'runway'] as const).filter((k) => prov[k] && data.integrations.some((x: any) => x.id === k)).map((k) => {
            const i = data.integrations.find((x: any) => x.id === k);
            return (
              <div key={k} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <Toggle checked={prov[k].enabled} onChange={(enabled) => setProv({ ...prov, [k]: { ...prov[k], enabled } })} label={`Approve ${i.name}`} disabled={!i.configured && !prov[k].enabled} />
                <div className="min-w-0 flex-1"><p className="text-[13.5px] font-semibold">{i.name}</p><p className="text-[12.5px] text-muted-foreground">{i.purpose}{!i.configured ? ' · API key not configured' : ''}{i.error ? ` · ${i.error}` : ''}</p></div>
                <label className="flex items-center gap-2 text-[12.5px] text-muted-foreground">Monthly budget (USD)<Input type="number" min={0} value={prov[k].monthlyBudgetUsd} onChange={(e) => setProv({ ...prov, [k]: { ...prov[k], monthlyBudgetUsd: Number(e.target.value) } })} className="h-8 w-24 tabular" /></label>
              </div>
            );
          })}
        </div>
        <div className="mt-4 flex flex-wrap gap-2"><Button variant="primary" onClick={saveProviders}>Save approvals</Button><Button icon={<RefreshCw className="size-4" />} onClick={checkModels}>Check available OpenAI models</Button></div>
        {models && (
          <div className="mt-4 rounded-md bg-muted/60 p-3 text-[12.5px]">
            {models.note ? <p>{models.note}</p> : <>
              <p><span className="font-semibold">Text model in use:</span> {data.integrations.find((x: any) => x.id === 'openai')?.textModel ?? '—'} · <span className="font-semibold">Image model:</span> {data.integrations.find((x: any) => x.id === 'openai')?.imageModel ?? '—'}</p>
              <p className="mt-1 text-muted-foreground">Preferences (first available is used): text {models.preferences.text.join(', ')}; image {models.preferences.image.join(', ')}</p>
              <p className="mt-1 text-muted-foreground">Available to this account: {models.models.slice(0, 40).join(', ')}</p>
            </>}
          </div>
        )}
      </Card>
      <MailServerCard onSaved={reload} />
      <Card title="All integrations">
        <ul className="divide-y divide-border">
          {data.integrations.map((i: any) => (
            <li key={i.id} className="flex items-start gap-3 py-2.5 first:pt-0 last:pb-0">
              <span className="mt-0.5">{Icon(i)}</span>
              <div className="min-w-0 flex-1"><p className="text-[13.5px] font-semibold">{i.name}</p><p className="text-[12.5px] text-muted-foreground">{i.purpose}{i.note ? ` · ${i.note}` : ''}</p></div>
              <span className="text-[12px] text-muted-foreground">{i.configured && i.approved ? 'Ready' : i.configured ? 'Configured, not approved' : 'Not available'}</span>
            </li>
          ))}
        </ul>
      </Card>
      {settings && <PricingCard settings={settings} onSaved={reloadSettings} />}
    </div>
  );
}

const MAIL_PRESETS: Array<[string, string, number, boolean]> = [
  ['Resend', 'smtp.resend.com', 465, true],
  ['Mailgun', 'smtp.mailgun.org', 587, false],
  ['Google Workspace', 'smtp.gmail.com', 465, true],
  ['Microsoft 365', 'smtp.office365.com', 587, false],
  ['Zoho', 'smtp.zoho.in', 465, true],
  ['Amazon SES (Mumbai)', 'email-smtp.ap-south-1.amazonaws.com', 587, false],
  ['Brevo', 'smtp-relay.brevo.com', 587, false],
];

/** One SMTP server for the whole agency. Customers only choose the address their emails come from. */
function MailServerCard({ onSaved }: { onSaved: () => void }) {
  const { data, reload } = useApi<any>('/admin/mail-server');
  const toast = useToast();
  const [f, setF] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const sv = data?.server;
  useEffect(() => { if (data) setF({ host: sv?.host ?? '', port: sv?.port ?? 587, secure: sv?.secure ?? false, user: sv?.user ?? '', password: '', fromEmail: sv?.fromEmail ?? '', domains: (sv?.domains ?? []).join(', ') }); }, [data]); // eslint-disable-line
  if (!f) return null;
  const save = async () => {
    setBusy(true); setErr(null);
    try { await api.put('/admin/mail-server', { host: f.host, port: Number(f.port), secure: f.secure, user: f.user, fromEmail: f.fromEmail, domains: String(f.domains).split(/[,\s]+/).filter(Boolean), ...(f.password ? { password: f.password } : {}) }); toast.success('Mail server saved', 'The connection test passed.'); setF({ ...f, password: '' }); reload(); onSaved(); }
    catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  const test = async () => { const r = await api.post('/admin/mail-server/test', {}); if (r.ok) toast.success('Mail server works'); else toast.error('Mail server test failed', r.error); reload(); };
  return (
    <Card title="Agency mail server (SMTP)" description="One server sends email for every customer: campaigns, inbox replies, notifications and password resets. Each customer only sets the address their emails come from (Customers → Accounts → Sender email)."
      action={sv ? <span className="flex items-center gap-2">{sv.lastError ? <Status tone="error">Not working</Status> : <Status tone="success">Connected</Status>}<Button size="sm" onClick={test}>Test</Button></span> : <Status tone="warning">Not set up</Status>}>
      <div className="flex max-w-[640px] flex-col gap-4">
        {err && <ErrorNote>{err}</ErrorNote>}
        {sv?.lastError && <ErrorNote>{sv.lastError}</ErrorNote>}
        {sv?.source === 'environment' && <Notice tone="info" title="Using SYSTEM_SMTP_URL">The server below comes from the environment. Saving here replaces it.</Notice>}
        <div className="flex flex-wrap gap-1.5">{MAIL_PRESETS.map(([n, host, port, secure]) => <Button key={n} size="xs" variant="subtle" onClick={() => setF({ ...f, host, port, secure })}>{n}</Button>)}</div>
        <div className="grid grid-cols-[1fr_96px] gap-3">
          <Field label="Server"><Input value={f.host} onChange={(e) => setF({ ...f, host: e.target.value })} placeholder="smtp.mailgun.org" /></Field>
          <Field label="Port"><Input type="number" value={f.port} onChange={(e) => setF({ ...f, port: Number(e.target.value) })} /></Field>
        </div>
        <div className="flex items-center gap-2.5"><Toggle checked={f.secure} onChange={(secure) => setF({ ...f, secure })} label="Use SSL/TLS" /><span className="text-[13px]">Use SSL/TLS from the start (port 465). Port 587 upgrades with STARTTLS.</span></div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Username"><Input value={f.user} onChange={(e) => setF({ ...f, user: e.target.value })} autoComplete="off" placeholder="postmaster@mg.voilacode.com" /></Field>
          <Field label="Password or API key" hint={sv?.source === 'settings' ? 'Leave empty to keep the saved password.' : undefined}><Input type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} autoComplete="new-password" /></Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Default from address" hint="A verified address. Used for notifications, and for customers whose domain is not verified."><Input type="email" value={f.fromEmail} onChange={(e) => setF({ ...f, fromEmail: e.target.value })} placeholder="noreply@mail.voilacode.com" /></Field>
          <Field label="Verified sending domains" hint="Comma-separated. Customers on these domains send from their own address."><Input value={f.domains} onChange={(e) => setF({ ...f, domains: e.target.value })} placeholder={f.fromEmail.split('@')[1] || 'mail.voilacode.com'} /></Field>
        </div>
        <p className="text-[12.5px] text-muted-foreground">A customer whose domain is not listed sends from the default address with their own sender name, and replies go to the customer's email. Gmail and Microsoft 365 only send from addresses the account owns, so a relay such as Resend, Mailgun or SES is the right choice here.</p>
        <div><Button variant="primary" loading={busy} disabled={f.host.length < 3 || !f.user} onClick={save} icon={<KeyRound className="size-4" />}>Test and save</Button></div>
      </div>
    </Card>
  );
}

function PricingCard({ settings, onSaved }: { settings: any; onSaved: () => void }) {
  const [p, setP] = useState(settings.pricing);
  const [c, setC] = useState(settings.credits);
  const toast = useToast();
  const n = (v: any) => Number(v);
  return (
    <Card title="Prices and credits" description="Price estimates reserve budget before each call; the measured cost of every call is then recorded. Check them against the providers' current price lists.">
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-7">
        <Field label="Text input $/M tokens"><Input type="number" step="0.01" value={p.text.inputPerMTok} onChange={(e) => setP({ ...p, text: { ...p.text, inputPerMTok: n(e.target.value) } })} /></Field>
        <Field label="Text output $/M tokens"><Input type="number" step="0.01" value={p.text.outputPerMTok} onChange={(e) => setP({ ...p, text: { ...p.text, outputPerMTok: n(e.target.value) } })} /></Field>
        <Field label="Image draft $"><Input type="number" step="0.001" value={p.image.low} onChange={(e) => setP({ ...p, image: { ...p.image, low: n(e.target.value) } })} /></Field>
        <Field label="Image standard $"><Input type="number" step="0.001" value={p.image.medium} onChange={(e) => setP({ ...p, image: { ...p.image, medium: n(e.target.value) } })} /></Field>
        <Field label="Image high $"><Input type="number" step="0.001" value={p.image.high} onChange={(e) => setP({ ...p, image: { ...p.image, high: n(e.target.value) } })} /></Field>
        <Field label="Gemini image $"><Input type="number" step="0.001" value={p.geminiImage ?? 0.04} onChange={(e) => setP({ ...p, geminiImage: n(e.target.value) })} /></Field>
        <Field label="Serper $/query"><Input type="number" step="0.0001" value={p.serperPerQuery} onChange={(e) => setP({ ...p, serperPerQuery: n(e.target.value) })} /></Field>
      </div>
      <p className="mb-2 mt-5 text-[13px] font-semibold">Credits charged to the customer per operation</p>
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {Object.keys(c).map((k) => <Field key={k} label={k.charAt(0).toUpperCase() + k.slice(1)}><Input type="number" min={0} value={c[k]} onChange={(e) => setC({ ...c, [k]: n(e.target.value) })} /></Field>)}
      </div>
      <Button className="mt-4" onClick={async () => { await api.put('/admin/settings/pricing', p); await api.put('/admin/settings/credits', c); toast.success('Saved'); onSaved(); }}>Save prices and credits</Button>
    </Card>
  );
}

export function UsageSettings() {
  const { data } = useApi<any>('/admin/usage');
  const cols: Column<any>[] = [
    { key: 'n', header: 'Customer', cell: (c) => <span className="font-semibold">{c.name}</span> },
    { key: 'cr', header: 'Credits', align: 'right', cell: (c) => <Bar used={c.creditsUsed} limit={c.monthlyCredits} /> },
    { key: 'ai', header: 'AI spend', align: 'right', cell: (c) => <span className="tabular">{fmtUsd(c.aiSpendUsd)} <span className="text-muted-foreground">/ {fmtUsd(c.monthlyAiBudgetUsd)}</span></span> },
    { key: 's', header: 'Searches', align: 'right', hideBelow: 'md', cell: (c) => <Bar used={c.searches} limit={c.monthlySearchLimit} /> },
    { key: 'e', header: 'Emails', align: 'right', hideBelow: 'md', cell: (c) => <Bar used={c.emails} limit={c.monthlyEmailLimit} /> },
    { key: 't', header: 'Total provider cost', align: 'right', hideBelow: 'lg', cell: (c) => <span className="font-semibold tabular">{fmtUsd(c.totalSpendUsd)}</span> },
  ];
  return <Card title={`Usage this month${data ? ` (${data.month})` : ''}`} description="Measured per call from each provider response. Limits are set on each customer's Services tab.">{!data ? <RowsSkeleton /> : <div className="-mx-5 -my-5"><DataTable rows={data.customers} columns={cols} empty={<Empty title="No customers yet" />} /></div>}</Card>;
}

function Bar({ used, limit }: { used: number; limit: number }) {
  const pct = limit ? Math.min(100, (used / limit) * 100) : 0;
  return <span className="inline-flex items-center gap-2"><span className="tabular">{used}<span className="text-muted-foreground"> / {limit}</span></span><span className="hidden h-1.5 w-14 overflow-hidden rounded-full bg-muted sm:inline-block"><span className={cx('block h-full', pct > 90 ? 'bg-error' : pct > 70 ? 'bg-warning' : 'bg-primary')} style={{ width: `${pct}%` }} /></span></span>;
}

export function AuditSettings() {
  const { data } = useApi<any>('/admin/audit?limit=150');
  const { data: jobs, reload } = useApi<any>('/admin/jobs', { pollMs: 15_000 });
  const toast = useToast();
  const jcols: Column<any>[] = [
    { key: 't', header: 'Job', cell: (j) => <span className="font-mono text-[12.5px]">{j.type}</span> },
    { key: 's', header: 'Status', cell: (j) => <Status tone={j.status === 'DEAD' ? 'error' : j.status === 'RUNNING' ? 'info' : 'neutral'}>{j.status.toLowerCase()}</Status> },
    { key: 'a', header: 'Attempts', align: 'right', cell: (j) => <span className="tabular">{j.attempts}/{j.maxAttempts}</span> },
    { key: 'r', header: 'Run at', hideBelow: 'md', cell: (j) => <span className="text-muted-foreground">{fmtDate(j.runAt, true)}</span> },
    { key: 'e', header: 'Last error', hideBelow: 'lg', cell: (j) => <span className="line-clamp-1 max-w-[320px] text-[12.5px] text-error">{j.lastError ?? ''}</span> },
    { key: 'x', header: '', align: 'right', cell: (j) => j.status === 'DEAD' ? <Button size="xs" icon={<RotateCcw className="size-3.5" />} onClick={async () => { await api.post(`/admin/jobs/${j.id}/retry`); reload(); toast.success('Queued again'); }}>Retry</Button> : j.status === 'QUEUED' ? <Button size="xs" variant="ghost" icon={<Ban className="size-3.5" />} onClick={async () => { await api.post(`/admin/jobs/${j.id}/cancel`); reload(); }}>Cancel</Button> : null },
  ];
  return (
    <div className="flex flex-col gap-5">
      <Card title="Background jobs" description={jobs ? Object.entries(jobs.counts).map(([k, v]) => `${k.toLowerCase()} ${v}`).join(' · ') : undefined} action={<Button size="sm" onClick={async () => { await api.post('/admin/retention/run'); toast.success('Retention clean-up queued'); }}>Run retention now</Button>}>
        {!jobs ? <RowsSkeleton /> : <div className="-mx-5 -my-5"><DataTable rows={jobs.jobs} columns={jcols} empty={<Empty title="No queued, running or failed jobs" />} /></div>}
      </Card>
      <Card title="Audit log" description="Sign-ins, approvals, publishing, sending, settings and data changes.">
        {!data ? <RowsSkeleton /> : (
          <ol className="-my-2 divide-y divide-border">
            {data.entries.map((e: any) => (
              <li key={e.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-2 text-[13px]">
                <span className="w-36 shrink-0 text-[12px] text-muted-foreground tabular">{fmtDate(e.createdAt, true)}</span>
                <span className="font-mono text-[12.5px]">{e.action}</span>
                <span className="text-muted-foreground">{e.actor ?? 'system'}{e.customer ? ` · ${e.customer}` : ''}</span>
              </li>
            ))}
          </ol>
        )}
      </Card>
    </div>
  );
}
