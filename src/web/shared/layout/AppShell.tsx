/**
 * Signed-in application frame: compact midnight-navy sidebar + full-height workspace.
 * Agency staff get the customer switcher at the top of the sidebar; customers see their business.
 * Settings, team, integrations, billing and preferences live in the profile menu, not the main nav.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Home, Building2, Megaphone, Radar, Send, Inbox, KanbanSquare, BarChart3, Search, Bell, Menu, ChevronsUpDown, Check,
  Settings, Users, PlugZap, CreditCard, ScrollText, Moon, Sun, LogOut, LayoutGrid, UserRound, X, Plus,
} from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@voilajsx/uikit/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@voilajsx/uikit/popover';
import { useTheme } from '@voilajsx/uikit/theme-provider';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { Guard, useSession, type Role } from '../lib/session';
import { ScopeProvider, useScope } from './scope';
import { Logo } from './brand';
import { Avatar, cx, Kbd } from '../ui/core';
import { api } from '../lib/api';
import { useApi } from '../lib/useApi';
import { timeAgo } from '../lib/format';

interface NavItem { to: string; label: string; icon: typeof Home; keepScope?: boolean }

export const AGENCY_NAV: NavItem[] = [
  { to: '/dashboard', label: 'Dashboard', icon: Home },
  { to: '/customers', label: 'Customers', icon: Building2 },
  { to: '/marketing', label: 'Marketing', icon: Megaphone, keepScope: true },
  { to: '/lead-finder', label: 'Lead Finder', icon: Radar, keepScope: true },
  { to: '/campaigns', label: 'Email Campaigns', icon: Send, keepScope: true },
  { to: '/inbox', label: 'Inbox', icon: Inbox, keepScope: true },
  { to: '/crm', label: 'CRM', icon: KanbanSquare, keepScope: true },
  { to: '/reports', label: 'Reports', icon: BarChart3, keepScope: true },
];

export const CUSTOMER_NAV: NavItem[] = [
  { to: '/portal', label: 'Overview', icon: Home },
  { to: '/portal/content', label: 'Content', icon: LayoutGrid },
  { to: '/portal/leads', label: 'Leads', icon: UserRound },
  { to: '/portal/inbox', label: 'Inbox', icon: Inbox },
  { to: '/portal/pipeline', label: 'Pipeline', icon: KanbanSquare },
  { to: '/portal/reports', label: 'Reports', icon: BarChart3 },
];

const STAFF: Role[] = ['SUPER_ADMIN', 'EMPLOYEE'];

/** Wrap every agency page. `width` picks the content frame for the page's layout. */
export function AgencyPage({ children, width = 'wide', title, bare }: { children: ReactNode; width?: 'wide' | 'full' | 'narrow'; title?: string; bare?: boolean }) {
  return (
    <Guard roles={STAFF}>
      <ScopeProvider>
        {bare ? <Bare title={title}>{children}</Bare> : <Shell nav={AGENCY_NAV} width={width} title={title}>{children}</Shell>}
      </ScopeProvider>
    </Guard>
  );
}

export function PortalPage({ children, width = 'wide', title }: { children: ReactNode; width?: 'wide' | 'full' | 'narrow'; title?: string }) {
  return (
    <Guard roles={['CUSTOMER']}>
      <Shell nav={CUSTOMER_NAV} width={width} title={title}>{children}</Shell>
    </Guard>
  );
}

/** Focused full-screen workspace (creative editor): no navigation chrome. */
function Bare({ children, title }: { children: ReactNode; title?: string }) {
  useEffect(() => { if (title) document.title = `${title} · VoilaMark`; }, [title]);
  return <div className="h-dvh overflow-hidden bg-background">{children}</div>;
}

function Shell({ nav, children, width, title }: { nav: NavItem[]; children: ReactNode; width: 'wide' | 'full' | 'narrow'; title?: string }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const loc = useLocation();
  useEffect(() => { setMobileOpen(false); }, [loc.pathname]);
  useEffect(() => { if (title) document.title = `${title} · VoilaMark`; }, [title]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPaletteOpen((o) => !o); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const frame = width === 'full' ? 'h-full' : width === 'narrow' ? 'mx-auto w-full max-w-[880px] px-4 py-6 sm:px-6 lg:px-8' : 'mx-auto w-full max-w-[1320px] px-4 py-6 sm:px-6 lg:px-8';

  return (
    <div className="flex h-dvh overflow-hidden bg-background">
      <aside className="hidden w-[236px] shrink-0 lg:flex">
        <Sidebar nav={nav} onSearch={() => setPaletteOpen(true)} />
      </aside>

      <DialogPrimitive.Root open={mobileOpen} onOpenChange={setMobileOpen}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-black/40 lg:hidden" />
          <DialogPrimitive.Content aria-describedby={undefined} className="fixed inset-y-0 left-0 z-50 flex w-[272px] animate-[vm-fade-in_150ms_ease-out] lg:hidden">
            <DialogPrimitive.Title className="sr-only">Navigation</DialogPrimitive.Title>
            <Sidebar nav={nav} onSearch={() => { setMobileOpen(false); setPaletteOpen(true); }} onClose={() => setMobileOpen(false)} />
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-12 shrink-0 items-center justify-between border-b border-white/5 bg-nav px-3 lg:hidden">
          <button onClick={() => setMobileOpen(true)} aria-label="Open navigation" className="inline-flex size-9 items-center justify-center rounded-md text-nav-foreground hover:bg-nav-surface"><Menu className="size-5" /></button>
          <Logo size={22} />
          <NotificationsButton compact />
        </header>
        <main id="main" className="min-h-0 flex-1 overflow-y-auto scrollbar-thin">
          <div className={frame}>{children}</div>
        </main>
      </div>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} nav={nav} />
    </div>
  );
}

function Sidebar({ nav, onSearch, onClose }: { nav: NavItem[]; onSearch: () => void; onClose?: () => void }) {
  const { user } = useSession();
  const staff = user?.role !== 'CUSTOMER';
  return (
    <div className="flex h-full w-full flex-col bg-nav text-nav-foreground">
      <div className="flex h-14 items-center justify-between px-4">
        <Logo size={24} />
        {onClose && <button onClick={onClose} aria-label="Close navigation" className="inline-flex size-8 items-center justify-center rounded-md hover:bg-nav-surface"><X className="size-4" /></button>}
      </div>

      <div className="px-3">{staff ? <CustomerSwitcher /> : <CustomerIdentity />}</div>

      <button onClick={onSearch} className="mx-3 mt-2 flex h-8 items-center gap-2 rounded-md px-2.5 text-[13px] text-nav-muted transition-colors hover:bg-nav-surface hover:text-nav-foreground">
        <Search className="size-[15px]" />
        <span>Search</span>
        <span className="ml-auto flex gap-0.5 opacity-80"><span className="rounded bg-white/8 px-1 text-[11px]">⌘K</span></span>
      </button>

      <nav className="mt-3 flex flex-col gap-px px-3" aria-label="Main">
        {nav.map((item) => <NavEntry key={item.to} item={item} />)}
      </nav>

      <div className="mt-auto flex flex-col gap-px px-3 pb-3">
        <NotificationsButton />
        <ProfileMenu />
      </div>
    </div>
  );
}

function NavEntry({ item }: { item: NavItem }) {
  const loc = useLocation();
  const scopeParam = new URLSearchParams(loc.search).get('customer');
  const to = item.keepScope && scopeParam ? `${item.to}?customer=${scopeParam}` : item.to;
  const Icon = item.icon;
  const exact = item.to === '/portal';
  return (
    <NavLink
      to={to}
      end={exact}
      className={({ isActive }) => cx(
        'group relative flex h-8 items-center gap-2.5 rounded-md px-2.5 text-[13.5px] font-medium transition-colors',
        isActive ? 'bg-nav-surface text-nav-active' : 'text-nav-foreground/85 hover:bg-nav-surface/60 hover:text-nav-active',
      )}
    >
      {({ isActive }) => (
        <>
          {isActive && <span className="absolute inset-y-1.5 -left-3 w-[3px] rounded-r bg-primary" aria-hidden />}
          <Icon className={cx('size-[16px]', isActive ? 'text-white' : 'text-nav-muted group-hover:text-nav-foreground')} strokeWidth={1.9} />
          {item.label}
        </>
      )}
    </NavLink>
  );
}

function CustomerSwitcher() {
  const { customers, customer, setCustomerId, loading } = useScope();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const { user } = useSession();
  const navigate = useNavigate();
  const list = customers.filter((c) => c.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button className="flex h-11 w-full items-center gap-2.5 rounded-lg border border-white/6 bg-nav-surface/70 px-2.5 text-left transition-colors hover:bg-nav-surface" aria-label="Choose customer">
          {customer ? <Avatar name={customer.name} src={customer.logoUrl} size={24} /> : <span className="flex size-6 items-center justify-center rounded-md bg-white/8"><Building2 className="size-3.5 text-nav-foreground" /></span>}
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-semibold text-white">{customer ? customer.name : 'All customers'}</span>
            <span className="block truncate text-[11.5px] text-nav-muted">{customer ? customer.industry : loading ? 'Loading…' : `${customers.length} workspaces`}</span>
          </span>
          <ChevronsUpDown className="size-3.5 text-nav-muted" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" sideOffset={6} className="w-[260px] rounded-lg border border-border bg-popover p-1.5 text-popover-foreground shadow-lg">
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a customer" className="mb-1 h-8 w-full rounded-md bg-muted px-2.5 text-[13px] outline-none placeholder:text-muted-foreground" />
        <div className="max-h-72 overflow-y-auto scrollbar-thin">
          <SwitchRow active={!customer} onClick={() => { setCustomerId(null); setOpen(false); }} label="All customers" icon={<span className="flex size-5 items-center justify-center rounded bg-muted"><Building2 className="size-3" /></span>} />
          {list.map((c) => (
            <SwitchRow key={c.id} active={customer?.id === c.id} onClick={() => { setCustomerId(c.id); setOpen(false); }} label={c.name} sub={c.status === 'ONBOARDING' ? 'Onboarding' : undefined} icon={<Avatar name={c.name} src={c.logoUrl} size={20} />} />
          ))}
          {!list.length && <p className="px-2 py-3 text-[12.5px] text-muted-foreground">No customer matches “{q}”.</p>}
        </div>
        {user?.role === 'SUPER_ADMIN' && (
          <button onClick={() => { setOpen(false); navigate('/customers/enroll'); }} className="mt-1 flex h-8 w-full items-center gap-2 rounded-md border-t border-border px-2 pt-1 text-[13px] font-medium text-primary hover:bg-muted">
            <Plus className="size-3.5" /> Enroll a customer
          </button>
        )}
      </PopoverContent>
    </Popover>
  );
}

function SwitchRow({ active, onClick, label, sub, icon }: { active: boolean; onClick: () => void; label: string; sub?: string; icon: ReactNode }) {
  return (
    <button onClick={onClick} className={cx('flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-[13px]', active ? 'bg-soft font-semibold' : 'hover:bg-muted')}>
      {icon}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {sub && <span className="text-[11px] text-muted-foreground">{sub}</span>}
      {active && <Check className="size-3.5 text-primary" />}
    </button>
  );
}

function CustomerIdentity() {
  const { customer } = useSession();
  const { data } = useApi<any>(customer ? `/customers/${customer.id}` : null);
  const logo = data?.brand?.logoUrl;
  return (
    <div className="flex h-11 items-center gap-2.5 rounded-lg border border-white/6 bg-nav-surface/70 px-2.5">
      <Avatar name={customer?.name} src={logo} size={24} />
      <span className="min-w-0">
        <span className="block truncate text-[13px] font-semibold text-white">{customer?.name}</span>
        <span className="block text-[11.5px] text-nav-muted">Managed by Voilacode</span>
      </span>
    </div>
  );
}

function NotificationsButton({ compact }: { compact?: boolean }) {
  const { unread, refresh } = useSession();
  const [open, setOpen] = useState(false);
  const { data, reload } = useApi<{ notifications: any[] }>(open ? '/notifications' : null);
  const navigate = useNavigate();
  const markRead = async () => { await api.post('/notifications/read'); refresh(); reload(); };
  return (
    <Popover open={open} onOpenChange={(o) => { setOpen(o); if (!o && unread) markRead(); }}>
      <PopoverTrigger asChild>
        {compact ? (
          <button aria-label="Notifications" className="relative inline-flex size-9 items-center justify-center rounded-md text-nav-foreground hover:bg-nav-surface">
            <Bell className="size-[18px]" />{unread > 0 && <span className="absolute right-2 top-2 size-2 rounded-full bg-primary ring-2 ring-nav" />}
          </button>
        ) : (
          <button className="flex h-8 items-center gap-2.5 rounded-md px-2.5 text-[13.5px] font-medium text-nav-foreground/85 hover:bg-nav-surface/60 hover:text-white">
            <Bell className="size-[16px] text-nav-muted" strokeWidth={1.9} /> Notifications
            {unread > 0 && <span className="ml-auto rounded-full bg-primary px-1.5 text-[11px] font-semibold text-white tabular">{unread}</span>}
          </button>
        )}
      </PopoverTrigger>
      <PopoverContent side={compact ? 'bottom' : 'right'} align="end" sideOffset={8} className="w-[340px] rounded-lg border border-border bg-popover p-0 text-popover-foreground shadow-lg">
        <div className="flex items-center justify-between border-b border-border px-3.5 py-2.5">
          <p className="text-[13.5px] font-semibold">Notifications</p>
          {unread > 0 && <button onClick={markRead} className="text-[12.5px] font-medium text-primary hover:underline">Mark all read</button>}
        </div>
        <div className="max-h-[360px] overflow-y-auto scrollbar-thin">
          {!data && <p className="px-3.5 py-6 text-center text-[13px] text-muted-foreground">Loading…</p>}
          {data && !data.notifications.length && <p className="px-3.5 py-6 text-center text-[13px] text-muted-foreground">You are all caught up.</p>}
          {data?.notifications.map((n) => (
            <button key={n.id} onClick={() => { setOpen(false); if (n.link) navigate(n.link); }} className="flex w-full gap-2.5 border-b border-border px-3.5 py-2.5 text-left last:border-b-0 hover:bg-muted">
              <span className={cx('mt-1.5 size-1.5 shrink-0 rounded-full', n.readAt ? 'bg-transparent' : 'bg-primary')} />
              <span className="min-w-0">
                <span className="block text-[13px] font-semibold">{n.title}</span>
                {n.body && <span className="line-clamp-2 block text-[12.5px] text-muted-foreground">{n.body}</span>}
                <span className="mt-0.5 block text-[11.5px] text-muted-foreground">{timeAgo(n.createdAt)}</span>
              </span>
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function ProfileMenu() {
  const { user, signOut } = useSession();
  const { mode, setMode } = useTheme() as any;
  const navigate = useNavigate();
  if (!user) return null;
  const staff = user.role !== 'CUSTOMER';
  const admin = user.role === 'SUPER_ADMIN';
  const roleLabel = admin ? 'Super Admin' : user.role === 'EMPLOYEE' ? 'Voilacode team' : 'Customer';
  const go = (p: string) => navigate(p);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button className="mt-1 flex h-11 items-center gap-2.5 rounded-md px-2 text-left hover:bg-nav-surface/60">
          <Avatar name={user.name} size={26} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-semibold text-white">{user.name}</span>
            <span className="block truncate text-[11.5px] text-nav-muted">{roleLabel}</span>
          </span>
          <ChevronsUpDown className="size-3.5 text-nav-muted" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" className="w-[232px] rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-lg">
        <DropdownMenuLabel className="px-2 py-1.5 text-[12px] font-medium text-muted-foreground">{user.email}</DropdownMenuLabel>
        <DropdownMenuSeparator className="my-1 h-px bg-border" />
        <MenuItem icon={Settings} onSelect={() => go(staff ? '/settings' : '/portal/settings')}>Account</MenuItem>
        {staff && <MenuItem icon={Users} onSelect={() => go('/settings?tab=team')}>Team</MenuItem>}
        {admin && <MenuItem icon={PlugZap} onSelect={() => go('/settings?tab=integrations')}>Integrations &amp; AI</MenuItem>}
        {admin && <MenuItem icon={CreditCard} onSelect={() => go('/settings?tab=usage')}>Usage &amp; credits</MenuItem>}
        {admin && <MenuItem icon={ScrollText} onSelect={() => go('/settings?tab=audit')}>Audit log &amp; jobs</MenuItem>}
        <DropdownMenuSeparator className="my-1 h-px bg-border" />
        <MenuItem icon={mode === 'dark' ? Sun : Moon} onSelect={() => setMode(mode === 'dark' ? 'light' : 'dark')}>{mode === 'dark' ? 'Light mode' : 'Dark mode'}</MenuItem>
        <MenuItem icon={LogOut} onSelect={async () => { await signOut(); navigate('/login'); }}>Sign out</MenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function MenuItem({ icon: Icon, children, onSelect }: { icon: typeof Home; children: ReactNode; onSelect: () => void }) {
  return (
    <DropdownMenuItem onSelect={onSelect} className="flex h-8 cursor-pointer items-center gap-2 rounded-md px-2 text-[13px] outline-none data-[highlighted]:bg-muted">
      <Icon className="size-4 text-muted-foreground" /> {children}
    </DropdownMenuItem>
  );
}

function CommandPalette({ open, onClose, nav }: { open: boolean; onClose: () => void; nav: NavItem[] }) {
  const [q, setQ] = useState('');
  const [idx, setIdx] = useState(0);
  const navigate = useNavigate();
  const { user } = useSession();
  const staff = user?.role !== 'CUSTOMER';
  const { data } = useApi<{ customers: any[] }>(open && staff ? '/customers' : null);
  useEffect(() => { if (open) { setQ(''); setIdx(0); } }, [open]);

  const items = useMemo(() => {
    const base: Array<{ label: string; hint: string; to: string }> = nav.map((n) => ({ label: n.label, hint: 'Go to', to: n.to }));
    if (staff) {
      base.push(
        { label: 'Create a post', hint: 'Action', to: '/marketing?create=1' },
        { label: 'Find prospects', hint: 'Action', to: '/lead-finder' },
        { label: 'Create a campaign', hint: 'Action', to: '/campaigns/new' },
        { label: 'Review new enquiries', hint: 'Action', to: '/crm?view=enquiries' },
      );
      for (const c of data?.customers ?? []) base.push({ label: c.name, hint: 'Customer', to: `/customers/${c.id}` });
    }
    const s = q.trim().toLowerCase();
    return s ? base.filter((i) => i.label.toLowerCase().includes(s)) : base;
  }, [nav, staff, data, q]);

  const run = (to: string) => { onClose(); navigate(to); };
  return (
    <DialogPrimitive.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-[#0B1220]/35" />
        <DialogPrimitive.Content aria-describedby={undefined} className="fixed left-1/2 top-[14vh] z-50 w-[calc(100%-2rem)] max-w-[540px] -translate-x-1/2 overflow-hidden rounded-xl border border-border bg-popover shadow-lg outline-none">
          <DialogPrimitive.Title className="sr-only">Search</DialogPrimitive.Title>
          <div className="flex items-center gap-2 border-b border-border px-3.5">
            <Search className="size-4 text-muted-foreground" />
            <input
              autoFocus value={q} onChange={(e) => { setQ(e.target.value); setIdx(0); }} placeholder="Jump to a page, customer or action"
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') { e.preventDefault(); setIdx((i) => Math.min(i + 1, items.length - 1)); }
                if (e.key === 'ArrowUp') { e.preventDefault(); setIdx((i) => Math.max(i - 1, 0)); }
                if (e.key === 'Enter' && items[idx]) run(items[idx].to);
              }}
              className="h-12 flex-1 bg-transparent text-[14.5px] outline-none placeholder:text-muted-foreground"
            />
            <Kbd>esc</Kbd>
          </div>
          <div className="max-h-[340px] overflow-y-auto p-1.5 scrollbar-thin">
            {items.map((it, i) => (
              <button key={it.label + it.to} onMouseEnter={() => setIdx(i)} onClick={() => run(it.to)} className={cx('flex h-9 w-full items-center justify-between rounded-md px-2.5 text-left text-[13.5px]', i === idx && 'bg-muted')}>
                <span className="font-medium">{it.label}</span>
                <span className="text-[12px] text-muted-foreground">{it.hint}</span>
              </button>
            ))}
            {!items.length && <p className="px-3 py-6 text-center text-[13px] text-muted-foreground">Nothing matches “{q}”.</p>}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/** Shown on agency pages that work on one customer when none is chosen yet. */
export function ChooseCustomer({ purpose }: { purpose: string }) {
  const { customers, setCustomerId } = useScope();
  return (
    <div className="surface mx-auto mt-6 max-w-xl p-5">
      <p className="t-section">Choose a customer</p>
      <p className="mt-1 text-[13px] text-muted-foreground">{purpose}</p>
      <div className="mt-4 grid gap-1.5">
        {customers.map((c) => (
          <button key={c.id} onClick={() => setCustomerId(c.id)} className="flex h-11 items-center gap-3 rounded-md border border-border px-3 text-left hover:border-primary/40 hover:bg-soft">
            <Avatar name={c.name} src={c.logoUrl} size={24} />
            <span className="flex-1 text-[13.5px] font-semibold">{c.name}</span>
            <span className="text-[12.5px] text-muted-foreground">{c.industry}</span>
          </button>
        ))}
        {!customers.length && <p className="text-[13px] text-muted-foreground">No customers yet. Enroll one from Customers.</p>}
      </div>
    </div>
  );
}
