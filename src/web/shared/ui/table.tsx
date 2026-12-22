/**
 * Dense data table: sticky header, row hover, optional selection, keyboard-friendly row open.
 */
import type { ReactNode } from 'react';
import { cx } from './core';

export interface Column<T> {
  key: string;
  header: ReactNode;
  cell: (row: T) => ReactNode;
  width?: string;
  align?: 'left' | 'right';
  className?: string;
  hideBelow?: 'md' | 'lg' | 'xl';
}

const HIDE: Record<string, string> = { md: 'hidden md:table-cell', lg: 'hidden lg:table-cell', xl: 'hidden xl:table-cell' };

export function DataTable<T extends { id: string }>({ rows, columns, onRowClick, selected, onToggle, onToggleAll, activeId, empty, dense }: {
  rows: T[]; columns: Column<T>[]; onRowClick?: (row: T) => void;
  selected?: Set<string>; onToggle?: (id: string) => void; onToggleAll?: (all: boolean) => void; activeId?: string | null; empty?: ReactNode; dense?: boolean;
}) {
  const selectable = !!selected && !!onToggle;
  const allOn = selectable && rows.length > 0 && rows.every((r) => selected!.has(r.id));
  if (!rows.length && empty) return <>{empty}</>;
  return (
    <div className="overflow-x-auto scrollbar-thin">
      <table className="w-full border-separate border-spacing-0 text-[13.5px]">
        <thead>
          <tr>
            {selectable && (
              <th className="sticky top-0 z-10 w-10 border-b border-border bg-card px-3 py-2 text-left">
                <input type="checkbox" aria-label="Select all" checked={allOn} onChange={(e) => onToggleAll?.(e.target.checked)} className="size-3.5 accent-[var(--color-primary)]" />
              </th>
            )}
            {columns.map((c) => (
              <th key={c.key} style={{ width: c.width }} className={cx('sticky top-0 z-10 whitespace-nowrap border-b border-border bg-card px-3 py-2 text-left text-[12px] font-semibold text-muted-foreground', c.align === 'right' && 'text-right', c.hideBelow && HIDE[c.hideBelow])}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr
              key={r.id}
              onClick={onRowClick ? () => onRowClick(r) : undefined}
              onKeyDown={onRowClick ? (e) => { if (e.key === 'Enter') onRowClick(r); } : undefined}
              tabIndex={onRowClick ? 0 : undefined}
              className={cx('group transition-colors', onRowClick && 'cursor-pointer', activeId === r.id ? 'bg-soft' : 'hover:bg-muted/60', selected?.has(r.id) && 'bg-soft/70')}
            >
              {selectable && (
                <td className="border-b border-border px-3" onClick={(e) => e.stopPropagation()}>
                  <input type="checkbox" aria-label="Select row" checked={selected!.has(r.id)} onChange={() => onToggle!(r.id)} className="size-3.5 accent-[var(--color-primary)]" />
                </td>
              )}
              {columns.map((c) => (
                <td key={c.key} className={cx('border-b border-border px-3 align-middle', dense ? 'py-2' : 'py-2.5', c.align === 'right' && 'text-right', c.hideBelow && HIDE[c.hideBelow], c.className)}>
                  {c.cell(r)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
