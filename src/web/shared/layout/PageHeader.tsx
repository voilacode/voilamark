import type { ReactNode } from 'react';
import { cx } from '../ui/core';

/**
 * Page title row. One primary action sits on the right; secondary actions go before it.
 * No breadcrumbs or welcome copy: the sidebar already tells you where you are.
 */
export function PageHeader({ title, description, actions, children, className }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <div className={cx('flex flex-col gap-3 pb-4', className)}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="t-title">{title}</h1>
          {description && <p className="mt-0.5 text-[13.5px] text-muted-foreground">{description}</p>}
        </div>
        {actions && <div className="flex max-w-full flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children}
    </div>
  );
}
