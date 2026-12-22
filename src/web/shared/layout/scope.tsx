/**
 * Agency customer scope: the customer the employee is working on. Kept in the URL (?customer=)
 * so links are shareable, and remembered for the next page.
 */
import { createContext, useContext, useEffect, useMemo, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useApi } from '../lib/useApi';

export interface CustomerLite { id: string; name: string; slug: string; industry: string; status: string; logoUrl: string | null; colors: string[]; team: Array<{ id: string; name: string; isLead: boolean }>; connections: Array<{ kind: string; status: string }>; leads30d: number; scheduled: number; website: string | null; onboardingStep: number }

interface ScopeState { customers: CustomerLite[]; loading: boolean; customerId: string | null; customer: CustomerLite | null; setCustomerId: (id: string | null) => void; reload: () => void }
const Ctx = createContext<ScopeState | null>(null);
const KEY = 'vm-scope';

export function ScopeProvider({ children }: { children: ReactNode }) {
  const { data, loading, reload } = useApi<{ customers: CustomerLite[] }>('/customers');
  const [params, setParams] = useSearchParams();
  const fromUrl = params.get('customer');
  const customers = data?.customers ?? [];
  const customerId = fromUrl && customers.some((c) => c.id === fromUrl) ? fromUrl : fromUrl && loading ? fromUrl : null;

  useEffect(() => {
    if (fromUrl || loading || !customers.length) return;
    const saved = localStorage.getItem(KEY);
    if (saved && customers.some((c) => c.id === saved)) {
      const p = new URLSearchParams(params); p.set('customer', saved); setParams(p, { replace: true });
    }
  }, [fromUrl, loading, customers.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const value = useMemo<ScopeState>(() => ({
    customers, loading, customerId,
    customer: customers.find((c) => c.id === customerId) ?? null,
    setCustomerId: (id) => {
      const p = new URLSearchParams(params);
      if (id) { p.set('customer', id); localStorage.setItem(KEY, id); } else { p.delete('customer'); localStorage.removeItem(KEY); }
      setParams(p);
    },
    reload,
  }), [customers, loading, customerId, params, setParams, reload]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useScope() {
  const c = useContext(Ctx);
  if (!c) throw new Error('ScopeProvider missing');
  return c;
}
