/**
 * Drawers and dialogs (Radix primitives via UIKit), styled for VoilaMark.
 * Drawers are the default way to open a record without leaving the page.
 */
import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { cx } from './core';

export function Drawer({ open, onClose, title, subtitle, children, footer, width = 560, headerActions }: {
  open: boolean; onClose: () => void; title: ReactNode; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode; width?: number; headerActions?: ReactNode;
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-[#0B1220]/30 data-[state=open]:animate-[vm-fade-in_150ms_ease-out] dark:bg-black/50" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="fixed inset-y-0 right-0 z-50 flex w-full flex-col border-l border-border bg-card shadow-lg outline-none data-[state=open]:animate-[vm-drawer-in_220ms_cubic-bezier(0.2,0.8,0.2,1)]"
          style={{ maxWidth: width }}
        >
          <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
            <div className="min-w-0">
              <DialogPrimitive.Title className="t-section truncate text-[16px]">{title}</DialogPrimitive.Title>
              {subtitle && <div className="mt-0.5 text-[13px] text-muted-foreground">{subtitle}</div>}
            </div>
            <div className="flex items-center gap-1">
              {headerActions}
              <DialogPrimitive.Close className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Close"><X className="size-4" /></DialogPrimitive.Close>
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto scrollbar-thin">{children}</div>
          {footer && <div className="flex items-center justify-end gap-2 border-t border-border bg-card px-5 py-3">{footer}</div>}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

export function Modal({ open, onClose, title, description, children, footer, width = 480 }: {
  open: boolean; onClose: () => void; title: ReactNode; description?: ReactNode; children?: ReactNode; footer?: ReactNode; width?: number;
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-[#0B1220]/35 dark:bg-black/55" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="fixed left-1/2 top-[12vh] z-50 flex max-h-[80vh] w-[calc(100%-2rem)] -translate-x-1/2 flex-col rounded-xl border border-border bg-card shadow-lg outline-none data-[state=open]:animate-[vm-fade-in_160ms_ease-out]"
          style={{ maxWidth: width }}
        >
          <div className="px-5 pb-1 pt-5">
            <DialogPrimitive.Title className="t-section text-[16px]">{title}</DialogPrimitive.Title>
            {description && <p className="mt-1 text-[13px] text-muted-foreground">{description}</p>}
          </div>
          {children && <div className="min-h-0 overflow-y-auto px-5 py-3 scrollbar-thin">{children}</div>}
          {footer && <div className={cx('flex items-center justify-end gap-2 px-5 pb-5 pt-2')}>{footer}</div>}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/** A labelled block inside a drawer. */
export function DrawerSection({ title, children, aside, className }: { title?: ReactNode; children: ReactNode; aside?: ReactNode; className?: string }) {
  return (
    <section className={cx('border-b border-border px-5 py-4 last:border-b-0', className)}>
      {title && <div className="mb-2.5 flex items-center justify-between"><h3 className="t-overline uppercase">{title}</h3>{aside}</div>}
      {children}
    </section>
  );
}

export function KeyValues({ items }: { items: Array<[ReactNode, ReactNode]> }) {
  return (
    <dl className="grid grid-cols-[minmax(110px,max-content)_1fr] gap-x-4 gap-y-2 text-[13.5px]">
      {items.map(([k, v], i) => (
        <div key={i} className="contents">
          <dt className="text-muted-foreground">{k}</dt>
          <dd className="min-w-0 break-words">{v ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}
