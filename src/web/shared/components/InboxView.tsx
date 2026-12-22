/**
 * Unified inbox: conversation list and filters (left), the full conversation (centre), and the
 * lead, requirement and recommended action (right). Shared by agency staff and customers.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Search, RefreshCw, Send, ArrowLeft, PanelRight, CheckCircle2, AlertTriangle, Clock, ExternalLink, Inbox as InboxIcon, Building2 } from 'lucide-react';
import { useApi } from '../lib/useApi';
import { api, qs } from '../lib/api';
import { Avatar, Button, Empty, Input, Select, Status, Textarea, Meter, cx } from '../ui/core';
import { RowsSkeleton } from '../ui/skeleton';
import { useToast } from '../ui/toast';
import { timeAgo, fmtDate } from '../lib/format';

export const CLASS_UI: Record<string, { label: string; tone: any }> = {
  INTERESTED: { label: 'Interested', tone: 'success' }, MEETING: { label: 'Meeting requested', tone: 'success' }, MORE_INFO: { label: 'More information', tone: 'info' },
  FOLLOW_UP_LATER: { label: 'Follow up later', tone: 'warning' }, NOT_INTERESTED: { label: 'Not interested', tone: 'neutral' }, UNSUBSCRIBE: { label: 'Unsubscribe', tone: 'neutral' }, UNCLEAR: { label: 'Unclear', tone: 'neutral' },
};
const FILTERS: Array<[string, string]> = [['all', 'All conversations'], ['unread', 'Unread'], ['interested', 'Interested'], ['meeting', 'Meeting requested'], ['more_info', 'More information'], ['follow_up_later', 'Follow up later'], ['not_interested', 'Not interested'], ['unsubscribe', 'Unsubscribed'], ['unclear', 'Unclear']];

export function InboxView({ customerId, portal }: { customerId: string | null; portal?: boolean }) {
  const [params, setParams] = useSearchParams();
  const [filter, setFilter] = useState('all');
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const selected = params.get('thread');
  const [details, setDetails] = useState(true);
  const toast = useToast();
  useEffect(() => { const t = setTimeout(() => setQuery(q), 250); return () => clearTimeout(t); }, [q]);
  const { data, loading, reload } = useApi<any>(`/inbox/threads${qs({ customerId, filter, q: query })}`, { pollMs: 30_000 });
  const select = (id: string | null) => { const p = new URLSearchParams(params); if (id) p.set('thread', id); else p.delete('thread'); setParams(p); };
  const sync = async () => { if (!customerId) return; await api.post('/inbox/sync', { customerId }); toast.info('Checking the mailbox', 'New replies appear in a few seconds.'); setTimeout(reload, 4000); };
  const counts = data?.counts ?? {};

  return (
    <div className="flex h-full min-h-0 border-t border-border bg-card">
      {/* Left: filters + list */}
      <aside className={cx('flex w-full min-w-0 flex-col border-r border-border md:w-[340px] md:shrink-0', selected && 'max-md:hidden')}>
        <div className="flex items-center gap-2 border-b border-border px-3 py-2.5">
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search people or subjects" leading={<Search className="size-3.5" />} className="h-8" />
          {customerId && !portal && <button onClick={sync} aria-label="Check mailbox now" title="Check mailbox now" className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"><RefreshCw className="size-4" /></button>}
        </div>
        <div className="border-b border-border px-3 py-2"><Select value={filter} onChange={(e) => setFilter(e.target.value)} className="h-8 text-[13px]">{FILTERS.map(([v, l]) => <option key={v} value={v}>{l}{v !== 'all' && v !== 'unread' && counts[v.toUpperCase()] ? ` (${counts[v.toUpperCase()]})` : ''}</option>)}</Select></div>
        <ul className="min-h-0 flex-1 overflow-y-auto scrollbar-thin">
          {loading && !data && <RowsSkeleton rows={6} />}
          {data && !data.threads.length && <Empty icon={<InboxIcon className="size-4" />} title="No conversations">{filter === 'all' ? 'Replies to campaigns and emails with leads appear here.' : 'Nothing matches this filter.'}</Empty>}
          {data?.threads.map((t: any) => (
            <li key={t.id}>
              <button onClick={() => select(t.id)} className={cx('flex w-full gap-2.5 border-b border-border px-3 py-3 text-left transition-colors', selected === t.id ? 'bg-soft' : 'hover:bg-muted/60')}>
                <Avatar name={t.contactName ?? t.contactEmail} size={32} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2"><span className={cx('min-w-0 flex-1 truncate text-[13.5px]', t.unread ? 'font-bold' : 'font-semibold')}>{t.contactName ?? t.contactEmail}</span><span className="shrink-0 text-[11.5px] text-muted-foreground">{timeAgo(t.lastMessageAt)}</span></span>
                  <span className={cx('block truncate text-[13px]', t.unread ? 'text-foreground' : 'text-muted-foreground')}>{t.subject}</span>
                  <span className="mt-1 flex items-center gap-1.5">
                    {t.unread && <span className="size-1.5 rounded-full bg-primary" aria-label="Unread" />}
                    {t.classification && <Status tone={CLASS_UI[t.classification]?.tone} dot={false} className="h-5 px-1.5 text-[11px]">{CLASS_UI[t.classification]?.label}</Status>}
                    {!customerId && <span className="truncate text-[11.5px] text-muted-foreground">{t.customerName}</span>}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </aside>

      {/* Centre + right */}
      {selected ? <Conversation key={selected} id={selected} onBack={() => select(null)} details={details} setDetails={setDetails} onChanged={reload} portal={portal} />
        : <div className="hidden flex-1 items-center justify-center md:flex"><Empty icon={<InboxIcon className="size-4" />} title="Select a conversation">Choose a conversation on the left to read and reply.</Empty></div>}
    </div>
  );
}

function Conversation({ id, onBack, details, setDetails, onChanged, portal }: { id: string; onBack: () => void; details: boolean; setDetails: (v: boolean) => void; onChanged: () => void; portal?: boolean }) {
  const { data, reload } = useApi<any>(`/inbox/threads/${id}`);
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const toast = useToast();
  const t = data?.thread;
  useEffect(() => { if (t?.unread) api.post(`/inbox/threads/${id}/read`).then(onChanged); }, [t?.id]); // eslint-disable-line
  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }); }, [data?.messages?.length]);

  const send = async () => {
    setBusy(true);
    try {
      const r = await api.post(`/inbox/threads/${id}/reply`, { body, requestId: crypto.randomUUID() });
      if (r.message.status === 'SENT') { toast.success('Reply sent', 'The mail server accepted it.'); setBody(''); }
      else if (r.message.status === 'UNCERTAIN') { toast.info('Sent, but not confirmed', 'The mail server did not answer. Check the Sent folder before sending again.'); setBody(''); }
      else toast.error('Not sent', r.message.error);
      reload(); onChanged();
    } catch (e: any) { toast.error('Not sent', e.message); } finally { setBusy(false); }
  };
  const classify = async (c: string) => { await api.post(`/inbox/threads/${id}/classify`, { classification: c }); toast.success('Classification updated'); reload(); onChanged(); };

  if (!t) return <div className="flex-1"><RowsSkeleton rows={4} /></div>;
  const lead = data.lead; const p = data.prospect;
  return (
    <>
      <section className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-2 border-b border-border px-4 py-3">
          <button onClick={onBack} aria-label="Back to conversations" className="inline-flex size-8 items-center justify-center rounded-md hover:bg-muted md:hidden"><ArrowLeft className="size-4" /></button>
          <div className="min-w-0 flex-1"><p className="truncate text-[15px] font-semibold">{t.subject}</p><p className="truncate text-[12.5px] text-muted-foreground">{t.contactName ? `${t.contactName} · ` : ''}{t.contactEmail}</p></div>
          {t.classification && <Status tone={CLASS_UI[t.classification]?.tone}>{CLASS_UI[t.classification]?.label}</Status>}
          <button onClick={() => setDetails(!details)} aria-label="Toggle details" className="hidden size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted lg:inline-flex"><PanelRight className="size-4" /></button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto bg-background px-4 py-5 scrollbar-thin">
          <div className="mx-auto flex max-w-[760px] flex-col gap-3">
            {data.messages.map((m: any) => (
              <article key={m.id} className={cx('rounded-lg border px-4 py-3', m.direction === 'IN' ? 'border-border bg-card' : 'border-primary/15 bg-soft/60 dark:bg-soft')}>
                <header className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px]">
                  <span className="font-semibold">{m.direction === 'IN' ? (t.contactName ?? m.fromAddr) : `${m.fromAddr}`}</span>
                  <span className="text-muted-foreground">→ {m.toAddr}</span>
                  <span className="ml-auto text-muted-foreground">{fmtDate(m.sentAt ?? m.receivedAt ?? m.createdAt, true)}</span>
                </header>
                <pre className="whitespace-pre-wrap break-words font-sans text-[14px] leading-relaxed">{m.bodyText}</pre>
                {m.direction === 'OUT' && <DeliveryNote m={m} />}
              </article>
            ))}
            <div ref={endRef} />
          </div>
        </div>
        <footer className="border-t border-border bg-card px-4 py-3">
          {data.mailbox?.status !== 'CONNECTED' ? <p className="text-[13px] text-warning">The sending mailbox is not connected, so replies cannot be sent from VoilaMark.</p> : (
            <div className="mx-auto flex max-w-[760px] flex-col gap-2">
              {data.suggestedReply && !body && <button onClick={() => setBody(data.suggestedReply)} className="self-start rounded-md bg-soft px-2.5 py-1 text-[12.5px] font-medium text-accent-foreground hover:bg-accent">Use suggested reply</button>}
              <Textarea rows={3} value={body} onChange={(e) => setBody(e.target.value)} placeholder={`Reply to ${t.contactName ?? t.contactEmail} from ${data.mailbox.account}`} onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && body.trim()) send(); }} />
              <div className="flex items-center justify-between"><span className="text-[12px] text-muted-foreground">⌘ Enter to send · sent from {data.mailbox.account}</span><Button variant="primary" loading={busy} disabled={body.trim().length < 2} onClick={send} icon={<Send className="size-4" />}>Send reply</Button></div>
            </div>
          )}
        </footer>
      </section>

      {details && (
        <aside className="hidden w-[300px] shrink-0 flex-col overflow-y-auto border-l border-border scrollbar-thin lg:flex">
          <div className="border-b border-border px-4 py-4">
            <div className="flex items-center gap-3"><Avatar name={t.contactName ?? t.contactEmail} size={40} /><div className="min-w-0"><p className="truncate text-[14px] font-semibold">{t.contactName ?? lead?.name ?? p?.personName ?? t.contactEmail}</p><p className="truncate text-[12.5px] text-muted-foreground">{lead?.title ?? p?.personTitle ?? t.contactEmail}</p></div></div>
            {(lead?.company || p?.companyName) && <p className="mt-3 flex items-center gap-1.5 text-[13px]"><Building2 className="size-3.5 text-muted-foreground" />{lead?.company ?? p?.companyName}{p?.website && <a href={p.website} target="_blank" rel="noreferrer noopener" className="text-muted-foreground hover:text-primary"><ExternalLink className="size-3" /></a>}</p>}
          </div>
          <div className="border-b border-border px-4 py-4">
            <p className="t-overline mb-1.5 uppercase">Recommended action</p>
            <p className="text-[13.5px] leading-relaxed">{t.recommendation ?? 'Read the conversation and reply personally.'}</p>
            <div className="mt-3"><Select value={t.classification ?? ''} onChange={(e) => classify(e.target.value)} className="h-8 text-[13px]"><option value="" disabled>Classify this reply</option>{Object.entries(CLASS_UI).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</Select><p className="mt-1 text-[11.5px] text-muted-foreground">{t.classifiedBy === 'AI' ? 'Classified by AI' : t.classifiedBy === 'RULE' ? 'Classified by keyword rules' : t.classifiedBy === 'PERSON' ? 'Classified by a person' : 'Not classified yet'}</p></div>
          </div>
          <div className="border-b border-border px-4 py-4">
            <p className="t-overline mb-1.5 uppercase">Requirement</p>
            <p className="text-[13.5px] leading-relaxed">{lead?.requirement ?? p?.requirement ?? <span className="text-muted-foreground">Not recorded</span>}</p>
            {p && <div className="mt-3 grid grid-cols-2 gap-2 text-[12px] text-muted-foreground"><span>Fit <Meter value={p.fitScore} /></span><span>Intent <Meter value={p.intentScore} /></span></div>}
          </div>
          <div className="px-4 py-4 text-[13px]">
            {lead ? <Link to={portal ? `/portal/leads?lead=${lead.id}` : `/crm?customer=${t.customerId}&lead=${lead.id}`} className="flex items-center gap-1.5 font-semibold text-primary hover:underline"><CheckCircle2 className="size-3.5" />Open lead in {portal ? 'Leads' : 'CRM'}</Link> : <p className="text-muted-foreground">Not a lead yet. A positive reply moves the prospect into the CRM.</p>}
            {data.campaign && !portal && <Link to={`/campaigns/${data.campaign.id}`} className="mt-2 flex items-center gap-1.5 text-muted-foreground hover:text-foreground">Campaign: {data.campaign.name}</Link>}
          </div>
        </aside>
      )}
    </>
  );
}

function DeliveryNote({ m }: { m: any }) {
  const map: Record<string, [any, string, any]> = {
    SENT: [CheckCircle2, 'Accepted by the mail server', 'text-success'], UNCERTAIN: [Clock, 'Sent; the mail server did not confirm', 'text-warning'],
    FAILED: [AlertTriangle, `Not sent: ${m.error ?? ''}`, 'text-error'], BOUNCED: [AlertTriangle, 'Bounced', 'text-error'], SENDING: [Clock, 'Sending…', 'text-muted-foreground'],
  };
  const [Icon, label, cls] = map[m.status] ?? [Clock, m.status, 'text-muted-foreground'];
  return <p className={cx('mt-2 flex items-center gap-1.5 text-[12px]', cls)}><Icon className="size-3.5" />{label}</p>;
}

export function useInboxUnread(customerId: string | null) {
  const { data } = useApi<any>(`/inbox/threads${qs({ customerId, filter: 'unread' })}`, { pollMs: 60_000 });
  return useMemo(() => data?.threads?.length ?? 0, [data]);
}
