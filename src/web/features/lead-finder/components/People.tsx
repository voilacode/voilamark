/** Founders and decision makers of a lead: who they are, where we found them and how to reach them. */
import { useEffect, useState } from 'react';
import { Mail, UserSearch } from 'lucide-react';
import { api } from '../../../shared/lib/api';
import { Button, Notice } from '../../../shared/ui/core';
import { LinkedinIcon } from '../../../shared/ui/platform-icons';
import { useToast } from '../../../shared/ui/toast';

const BATCH = 10;
const ext = { target: '_blank', rel: 'noreferrer noopener' } as const;
const link = 'font-semibold text-primary hover:underline';

interface Found { items: Array<{ name: string; title: string; url: string; email?: string; emailSourceUrl?: string }>; status: string; error: string; companyUrl: string | null; requestedAt: string; searchedAt: string }
export const peopleOf = (p: any): Found => ({ items: [], status: '', error: '', companyUrl: null, requestedAt: '', searchedAt: '', ...(p.verification?.people ?? {}) });
/** Searching, unless the request is so old that the job must have stopped. */
export const isFinding = (p: any) => { const x = peopleOf(p); return x.status === 'SEARCHING' && Date.now() - Date.parse(x.requestedAt) < 5 * 60_000; };
const canFind = (p: any) => !!p.companyName && p.status !== 'SUPPRESSED' && !isFinding(p);

function useFind(rows: any[], reload: () => void) {
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const finding = rows.some(isFinding);
  useEffect(() => {
    if (!finding) return;
    const t = setInterval(reload, 2500);
    return () => clearInterval(t);
  }, [finding, reload]);
  const find = async (ids: string[]) => {
    setBusy(true);
    try { await api.post('/discovery/prospects/find-people', { ids }); reload(); }
    catch (e: any) { toast.error('Founders not searched', e.message); } finally { setBusy(false); }
  };
  return { find, loading: busy || finding };
}

/** Above the table: find founders for the next leads that were not searched yet. */
export function FindFounders({ rows, reload }: { rows: any[]; reload: () => void }) {
  const { find, loading } = useFind(rows, reload);
  const next = rows.filter((p) => canFind(p) && p.status !== 'REJECTED' && !peopleOf(p).searchedAt).slice(0, BATCH);
  const failed = rows.map(peopleOf).find((x) => x.status === 'FAILED');
  if (!next.length && !loading) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      <Button size="sm" loading={loading} onClick={() => find(next.map((p) => p.id))} icon={<UserSearch className="size-4" />}>{loading ? 'Finding founders' : `Find founders for ${next.length} ${next.length === 1 ? 'lead' : 'leads'}`}</Button>
      {!loading && <span className="text-[12.5px] text-muted-foreground">Uses {next.length} {next.length === 1 ? 'search' : 'searches'} from the monthly allowance</span>}
      {!loading && failed && <span className="text-[12.5px] text-error">{failed.error}</span>}
    </div>
  );
}

/** Table line: the most senior person we found. */
export function PersonLine({ p }: { p: any }) {
  const x = peopleOf(p).items.find((i) => i.name);
  if (!x) return null;
  return <a href={x.url} {...ext} onClick={(e) => e.stopPropagation()} title={`${x.name}, ${x.title}`} className="flex items-center gap-1.5 hover:underline"><LinkedinIcon className="size-3.5 shrink-0 text-primary" /><span className="truncate font-semibold">{x.name}</span></a>;
}

/** Drawer section. */
export function People({ p, reload }: { p: any; reload: () => void }) {
  const { find, loading } = useFind([p], reload);
  const x = peopleOf(p);
  return (
    <div className="flex flex-col gap-3 text-[13.5px]">
      {x.status === 'FAILED' && !loading && <Notice tone="warning" title="The search did not run">{x.error}</Notice>}
      {x.items.length > 0 && (
        <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
          {x.items.map((i) => (
            <li key={i.url} className="flex flex-col gap-1 p-3">
              <span className="font-semibold">{i.name || 'LinkedIn profile on their website'}</span>
              {i.title && <span className="text-muted-foreground">{i.title}</span>}
              <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <a href={i.url} {...ext} className={`inline-flex items-center gap-1.5 ${link}`}><LinkedinIcon className="size-3.5" />LinkedIn profile</a>
                {i.email && <span className="inline-flex items-center gap-1.5"><Mail className="size-3.5 text-muted-foreground" />{i.email} · <a href={i.emailSourceUrl} {...ext} className={link}>Where we found it</a></span>}
              </span>
            </li>
          ))}
        </ul>
      )}
      {!x.items.length && !loading && <p className="text-muted-foreground">{x.searchedAt ? 'No founder or CEO was found in public results.' : p.companyName ? 'Not searched yet.' : 'Add the company name in Details first.'}</p>}
      {x.companyUrl && <a href={x.companyUrl} {...ext} className={`inline-flex w-fit items-center gap-1.5 ${link}`}><LinkedinIcon className="size-3.5" />Company page on LinkedIn</a>}
      {x.items.some((i) => i.name) && <p className="text-[12.5px] text-muted-foreground">From public search results. Open the profile to confirm it is the right person before you contact them.</p>}
      {(canFind(p) || loading) && <div className="flex flex-wrap items-center gap-3"><Button size="sm" loading={loading} onClick={() => find([p.id])} icon={<UserSearch className="size-4" />}>{x.searchedAt ? 'Search again' : 'Find founders'}</Button><span className="text-[12.5px] text-muted-foreground">Uses 1 search</span></div>}
    </div>
  );
}
