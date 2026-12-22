/**
 * Customer content: approve or request changes, see what is scheduled and what was published.
 */
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CheckCircle2, MessageSquareWarning, ExternalLink, ImageIcon } from 'lucide-react';
import { PortalPage } from '../../../shared/layout/AppShell';
import { PageHeader } from '../../../shared/layout/PageHeader';
import { useSession } from '../../../shared/lib/session';
import { useApi } from '../../../shared/lib/useApi';
import { api } from '../../../shared/lib/api';
import { Button, Empty, Field, Status, Tabs, Textarea } from '../../../shared/ui/core';
import { Modal } from '../../../shared/ui/overlay';
import { LinkedInPreview } from '../../../shared/ui/LinkedInPreview';
import { RowsSkeleton } from '../../../shared/ui/skeleton';
import { useToast } from '../../../shared/ui/toast';
import { fmtDate } from '../../../shared/lib/format';

export default function PortalContentPage() {
  return <PortalPage title="Content"><Content /></PortalPage>;
}

function Content() {
  const { customer } = useSession();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') ?? 'approvals';
  const status = tab === 'approvals' ? 'IN_REVIEW' : tab === 'scheduled' ? 'APPROVED,SCHEDULED,PUBLISHING' : 'PUBLISHED';
  const { data, loading, reload } = useApi<any>(`/content?status=${status}`);
  const { data: counts } = useApi<any>('/content?status=IN_REVIEW');
  const [changes, setChanges] = useState<any>(null);
  const toast = useToast();
  const approve = async (id: string) => { try { await api.post(`/content/${id}/approve`, {}); toast.success('Approved', 'Your team will schedule it.'); reload(); } catch (e: any) { toast.error('Not approved', e.message); } };
  return (
    <>
      <PageHeader title="Content" description="Posts prepared for you by Voilacode. Nothing is published without your approval." />
      <Tabs value={tab} onChange={(t) => setParams({ tab: t })} className="mb-5" items={[{ value: 'approvals', label: 'Awaiting approval', count: counts?.items?.length }, { value: 'scheduled', label: 'Approved and scheduled' }, { value: 'published', label: 'Published' }]} />
      {loading && !data ? <RowsSkeleton /> : !data?.items?.length ? (
        <div className="surface"><Empty icon={<CheckCircle2 className="size-4" />} title={tab === 'approvals' ? 'Nothing to approve' : tab === 'scheduled' ? 'Nothing scheduled' : 'Nothing published yet'}>{tab === 'approvals' ? 'When your team sends a post for approval, it appears here with a preview.' : undefined}</Empty></div>
      ) : tab === 'approvals' ? (
        <div className="grid gap-6 lg:grid-cols-2 2xl:grid-cols-3">
          {data.items.map((it: any) => (
            <article key={it.id} className="flex flex-col gap-3">
              <LinkedInPreview author={customer?.name ?? ''} caption={it.caption} hashtags={it.hashtags} mediaUrl={it.thumbUrl} mediaKind={it.media?.[0] && it.videoId ? 'video' : 'image'} />
              <div className="flex gap-2"><Button variant="primary" className="flex-1" icon={<CheckCircle2 className="size-4" />} onClick={() => approve(it.id)}>Approve</Button><Button className="flex-1" icon={<MessageSquareWarning className="size-4" />} onClick={() => setChanges(it)}>Request changes</Button></div>
            </article>
          ))}
        </div>
      ) : (
        <div className="surface divide-y divide-border">
          {data.items.map((it: any) => (
            <div key={it.id} className="flex items-center gap-4 px-4 py-3">
              <span className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-md bg-muted">{it.thumbUrl ? <img src={it.thumbUrl} alt="" className="size-full object-cover" /> : <ImageIcon className="size-4 text-muted-foreground" />}</span>
              <div className="min-w-0 flex-1"><p className="truncate text-[14px] font-semibold">{it.title}</p><p className="line-clamp-1 text-[13px] text-muted-foreground">{it.caption}</p></div>
              <span className="hidden text-[13px] text-muted-foreground sm:block">{it.status === 'PUBLISHED' ? fmtDate(it.publishedAt, true) : it.scheduledAt ? fmtDate(it.scheduledAt, true) : 'Not scheduled yet'}</span>
              {it.externalUrl ? <a href={it.externalUrl} target="_blank" rel="noreferrer noopener" className="text-muted-foreground hover:text-primary" aria-label="View on LinkedIn"><ExternalLink className="size-4" /></a> : <Status tone={it.status === 'SCHEDULED' ? 'info' : 'success'}>{it.status === 'SCHEDULED' ? 'Scheduled' : 'Approved'}</Status>}
            </div>
          ))}
        </div>
      )}
      {changes && <ChangesModal item={changes} onClose={() => setChanges(null)} onDone={() => { setChanges(null); reload(); }} />}
    </>
  );
}

function ChangesModal({ item, onClose, onDone }: { item: any; onClose: () => void; onDone: () => void }) {
  const [c, setC] = useState('');
  const toast = useToast();
  return (
    <Modal open onClose={onClose} title="Request changes" description={item.title}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={c.trim().length < 3} onClick={async () => { await api.post(`/content/${item.id}/request-changes`, { comment: c }); toast.success('Sent to your team'); onDone(); }}>Send</Button></>}>
      <Field label="What should change?"><Textarea rows={4} value={c} onChange={(e) => setC(e.target.value)} placeholder="e.g. Mention our new Kondapur branch, and use a photo of our own reception." /></Field>
    </Modal>
  );
}
