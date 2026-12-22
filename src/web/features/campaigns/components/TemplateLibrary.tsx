/**
 * Reusable email templates: the shared Voilacode library and customer-specific templates.
 */
import { useState } from 'react';
import { Plus, Copy } from 'lucide-react';
import { useApi } from '../../../shared/lib/useApi';
import { api } from '../../../shared/lib/api';
import { useSession } from '../../../shared/lib/session';
import { Button, Field, Input, Textarea, ErrorNote, Status } from '../../../shared/ui/core';
import { Drawer } from '../../../shared/ui/overlay';
import { useToast } from '../../../shared/ui/toast';

export function TemplateLibrary({ customerId }: { customerId: string | null }) {
  const { data, reload } = useApi<any>(`/templates${customerId ? `?customerId=${customerId}` : ''}`);
  const [edit, setEdit] = useState<any>(null);
  const { user } = useSession();
  const canEdit = (t: any) => !!t.customerId || user?.role === 'SUPER_ADMIN';
  return (
    <>
      <div className="mb-3 flex justify-end">{(customerId || user?.role === 'SUPER_ADMIN') && <Button icon={<Plus className="size-4" />} onClick={() => setEdit({ customerId, name: '', subject: '', body: 'Hi {{firstName|there}},\n\n\n\n{{senderName}}\n{{customerName}}', followUps: [] })}>New template</Button>}</div>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {data?.templates?.map((t: any) => (
          <article key={t.id} className="surface flex flex-col p-4">
            <div className="flex items-start justify-between gap-2"><p className="t-section">{t.name}</p>{t.customerId ? <Status tone="primary" dot={false}>Customer</Status> : <Status dot={false}>Library</Status>}</div>
            <p className="mt-0.5 text-[12.5px] text-muted-foreground">{t.industry ?? 'Any industry'} · {1 + (t.followUps?.length ?? 0)} emails{t.purpose ? ` · ${t.purpose}` : ''}</p>
            <p className="mt-3 truncate text-[13px] font-semibold">{t.subject}</p>
            <p className="mt-1 line-clamp-4 whitespace-pre-line text-[13px] text-muted-foreground">{t.body}</p>
            <div className="mt-auto flex gap-2 pt-3">
              {canEdit(t) && <Button size="sm" onClick={() => setEdit(t)}>Edit</Button>}
              {customerId && !t.customerId && <Button size="sm" variant="ghost" icon={<Copy className="size-3.5" />} onClick={() => setEdit({ ...t, id: undefined, customerId, name: `${t.name} (customised)` })}>Customise</Button>}
            </div>
          </article>
        ))}
      </div>
      {edit && <Editor initial={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />}
    </>
  );
}

function Editor({ initial, onClose, onSaved }: { initial: any; onClose: () => void; onSaved: () => void }) {
  const [t, setT] = useState({ name: initial.name, industry: initial.industry ?? '', purpose: initial.purpose ?? '', subject: initial.subject, body: initial.body, followUps: initial.followUps ?? [] });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const save = async () => {
    setBusy(true); setErr(null);
    try {
      const body = { ...t, industry: t.industry || null, purpose: t.purpose || null };
      if (initial.id) await api.put(`/templates/${initial.id}`, body); else await api.post('/templates', { ...body, customerId: initial.customerId ?? null });
      toast.success('Template saved'); onSaved();
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <Drawer open onClose={onClose} width={680} title={initial.id ? 'Edit template' : 'New template'} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} onClick={save}>Save template</Button></>}>
      <div className="flex flex-col gap-4 p-5">
        {err && <ErrorNote>{err}</ErrorNote>}
        <div className="grid gap-3 sm:grid-cols-2"><Field label="Name"><Input value={t.name} onChange={(e) => setT({ ...t, name: e.target.value })} /></Field><Field label="Industry"><Input value={t.industry} onChange={(e) => setT({ ...t, industry: e.target.value })} placeholder="Any industry" /></Field></div>
        <Field label="Subject"><Input value={t.subject} onChange={(e) => setT({ ...t, subject: e.target.value })} /></Field>
        <Field label="Message" hint="Variables: {{firstName}}, {{company}}, {{requirement}}, {{service}}, {{customerName}}, {{senderName}}, {{opening}}. Add a fallback with {{company|your team}}."><Textarea rows={12} value={t.body} onChange={(e) => setT({ ...t, body: e.target.value })} className="font-[ui-monospace,monospace] text-[13px]" /></Field>
        {t.followUps.map((f: any, i: number) => (
          <div key={i} className="rounded-lg border border-border p-3">
            <div className="mb-2 flex items-center justify-between"><p className="text-[13px] font-semibold">Follow-up {i + 1}</p><label className="flex items-center gap-1.5 text-[12.5px] text-muted-foreground">after <Input type="number" min={1} value={f.delayDays} onChange={(e) => setT({ ...t, followUps: t.followUps.map((x: any, j: number) => (j === i ? { ...x, delayDays: Number(e.target.value) } : x)) })} className="h-7 w-14" /> days</label></div>
            <Input value={f.subject} onChange={(e) => setT({ ...t, followUps: t.followUps.map((x: any, j: number) => (j === i ? { ...x, subject: e.target.value } : x)) })} />
            <Textarea rows={4} className="mt-2" value={f.body} onChange={(e) => setT({ ...t, followUps: t.followUps.map((x: any, j: number) => (j === i ? { ...x, body: e.target.value } : x)) })} />
          </div>
        ))}
        {t.followUps.length < 4 && <Button size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => setT({ ...t, followUps: [...t.followUps, { delayDays: 4, subject: `Re: ${t.subject}`, body: 'Hi {{firstName|there}},\n\n\n\n{{senderName}}' }] })}>Add follow-up</Button>}
      </div>
    </Drawer>
  );
}
