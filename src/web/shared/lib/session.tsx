import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { api } from './api';
import { PageSkeleton } from '../ui/skeleton';

export type Role = 'SUPER_ADMIN' | 'EMPLOYEE' | 'CUSTOMER';
export interface SessionUser { id: string; email: string; name: string; role: Role; customerId: string | null; phone: string | null }
interface SessionState {
  user: SessionUser | null;
  customer: { id: string; name: string; slug: string; status: string } | null;
  unread: number;
  loading: boolean;
  refresh: () => Promise<void>;
  signIn: (email: string, password: string) => Promise<SessionUser>;
  signOut: () => Promise<void>;
}

const Ctx = createContext<SessionState | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [customer, setCustomer] = useState<SessionState['customer']>(null);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const r = await api.get('/auth/me');
      setUser(r.user); setCustomer(r.customer); setUnread(r.unreadNotifications);
    } catch {
      setUser(null); setCustomer(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => {
    const onUnauth = () => { setUser(null); setCustomer(null); };
    window.addEventListener('vm:unauthorized', onUnauth);
    return () => window.removeEventListener('vm:unauthorized', onUnauth);
  }, []);

  const signIn = async (email: string, password: string) => {
    const r = await api.post('/auth/login', { email, password });
    await refresh();
    return r.user as SessionUser;
  };
  const signOut = async () => {
    await api.post('/auth/logout').catch(() => {});
    setUser(null); setCustomer(null);
  };

  return <Ctx.Provider value={{ user, customer, unread, loading, refresh, signIn, signOut }}>{children}</Ctx.Provider>;
}

export function useSession() {
  const c = useContext(Ctx);
  if (!c) throw new Error('SessionProvider missing');
  return c;
}

export const isStaff = (u?: SessionUser | null) => u?.role === 'SUPER_ADMIN' || u?.role === 'EMPLOYEE';
export const homeFor = (u: SessionUser) => (u.role === 'CUSTOMER' ? '/portal' : '/dashboard');

/** Route guard. Staff pages and customer portal pages each declare who may open them. */
export function Guard({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const { user, loading } = useSession();
  const loc = useLocation();
  if (loading) return <PageSkeleton />;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  if (!roles.includes(user.role)) return <Navigate to={homeFor(user)} replace />;
  return <>{children}</>;
}
