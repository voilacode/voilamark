/**
 * VoilaMark core components. Restrained, compact, one visual language across every page.
 */
import { forwardRef, useId, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes, type SelectHTMLAttributes, type KeyboardEvent } from 'react';
import { Loader2, X, ChevronDown, Check } from 'lucide-react';
import { initials } from '../lib/format';

export const cx = (...c: Array<string | false | null | undefined>) => c.filter(Boolean).join(' ');

/* ---------------- Button ---------------- */
type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'subtle';
type Size = 'xs' | 'sm' | 'md';
const VARIANT: Record<Variant, string> = {
  primary: 'bg-primary text-primary-foreground hover:bg-primary-hover shadow-[0_1px_0_rgb(255_255_255/0.12)_inset,0_1px_2px_rgb(23_32_51/0.18)]',
  secondary: 'bg-card text-foreground border border-border-strong hover:bg-muted shadow-xs',
  ghost: 'text-foreground/80 hover:bg-muted hover:text-foreground',
  subtle: 'bg-soft text-accent-foreground hover:bg-accent',
  danger: 'bg-card text-error border border-border-strong hover:bg-error-soft',
};
const SIZE: Record<Size, string> = {
  xs: 'h-7 px-2 text-[12.5px] gap-1 rounded-md',
  sm: 'h-8 px-3 text-[13px] gap-1.5 rounded-md',
  md: 'h-9 px-3.5 text-[13.5px] gap-2 rounded-md',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant; size?: Size; loading?: boolean; icon?: ReactNode; iconRight?: ReactNode;
}
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', loading, icon, iconRight, className, children, disabled, type = 'button', ...rest }, ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      className={cx(/(^|\s)hidden(\s|$)/.test(className ?? '') ? '' : 'inline-flex', 'shrink-0 items-center justify-center whitespace-nowrap font-semibold transition-colors duration-100 disabled:opacity-55', VARIANT[variant], SIZE[size], className)}
      {...rest}
    >
      {loading ? <Loader2 className="size-4 animate-spin" aria-hidden /> : icon}
      {children}
      {iconRight}
    </button>
  );
});

export function IconButton({ label, children, className, size = 'md', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; size?: 'sm' | 'md' }) {
  return (
    <button type="button" aria-label={label} title={label} className={cx('inline-flex items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground', size === 'sm' ? 'size-7' : 'size-8', className)} {...rest}>
      {children}
    </button>
  );
}

/* ---------------- Form fields ---------------- */
export function Field({ label, hint, error, children, required, className, htmlFor, aside }: { label?: ReactNode; hint?: ReactNode; error?: string | null; children: ReactNode; required?: boolean; className?: string; htmlFor?: string; aside?: ReactNode }) {
  return (
    <div className={cx('flex flex-col gap-1.5', className)}>
      {label && (
        <div className="flex items-baseline justify-between gap-2">
          <label htmlFor={htmlFor} className="text-[13px] font-semibold text-foreground">
            {label}{required && <span className="ml-0.5 text-error" aria-hidden>*</span>}
          </label>
          {aside}
        </div>
      )}
      {children}
      {error ? <p className="text-[12.5px] text-error" role="alert">{error}</p> : hint ? <p className="text-[12.5px] text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

const inputBase = 'w-full rounded-md border border-input bg-card px-3 text-[14px] text-foreground placeholder:text-muted-foreground/70 shadow-xs transition-[border-color,box-shadow] focus:border-primary focus:outline-none focus:ring-3 focus:ring-primary/15 disabled:bg-muted disabled:text-muted-foreground';

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { leading?: ReactNode }>(function Input({ className, leading, ...rest }, ref) {
  if (leading) {
    return (
      <div className="relative">
        <span className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-muted-foreground">{leading}</span>
        <input ref={ref} className={cx(inputBase, 'h-9 pl-8', className)} {...rest} />
      </div>
    );
  }
  return <input ref={ref} className={cx(inputBase, 'h-9', className)} {...rest} />;
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, rows = 4, ...rest }, ref) {
  return <textarea ref={ref} rows={rows} className={cx(inputBase, 'resize-y py-2 leading-[1.55]', className)} {...rest} />;
});

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className="relative">
      <select className={cx(inputBase, 'h-9 appearance-none pr-8', className)} {...rest}>{children}</select>
      <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
    </div>
  );
}

export function Checkbox({ checked, onChange, label, description, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; description?: ReactNode; disabled?: boolean }) {
  const id = useId();
  return (
    <label htmlFor={id} className={cx('flex cursor-pointer items-start gap-2.5', disabled && 'cursor-not-allowed opacity-60')}>
      <span className="relative mt-[2px] inline-flex">
        <input id={id} type="checkbox" className="peer sr-only" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
        <span className={cx('flex size-4 items-center justify-center rounded-[4px] border transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-primary/40', checked ? 'border-primary bg-primary text-primary-foreground' : 'border-border-strong bg-card')}>
          {checked && <Check className="size-3" strokeWidth={3} />}
        </span>
      </span>
      <span className="flex flex-col">
        <span className="text-[13.5px] font-medium">{label}</span>
        {description && <span className="text-[12.5px] text-muted-foreground">{description}</span>}
      </span>
    </label>
  );
}

export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx('relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-50', checked ? 'bg-primary' : 'bg-border-strong')}
    >
      <span className={cx('inline-block size-4 rounded-full bg-white shadow-sm transition-transform', checked ? 'translate-x-[18px]' : 'translate-x-[2px]')} />
    </button>
  );
}

/** Free-text chips: type and press Enter or comma. */
export function TagInput({ value, onChange, placeholder, suggestions = [], max = 30, hashtags = false }: { value: string[]; onChange: (v: string[]) => void; placeholder?: string; suggestions?: string[]; max?: number; hashtags?: boolean }) {
  const [text, setText] = useState('');
  /** Adds one or many items: commas always separate; for hashtags, spaces and # separate too. */
  const add = (t: string) => {
    const parts = t.split(hashtags ? /[,\s#]+/ : /,+/).map((x) => x.trim()).filter(Boolean);
    const next = [...value];
    for (const v of parts) if (!next.includes(v) && next.length < max) next.push(v);
    if (next.length !== value.length) onChange(next);
    setText('');
  };
  const change = (t: string) => {
    // Typing or pasting a separator turns everything before it into tags immediately.
    const sep = hashtags ? /[,\s]/ : /,/;
    if (sep.test(t)) {
      const lastSep = Math.max(t.lastIndexOf(','), hashtags ? Math.max(t.lastIndexOf(' '), t.lastIndexOf('\n')) : -1);
      add(t.slice(0, lastSep));
      setText(t.slice(lastSep + 1));
    } else setText(t);
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(text); }
    if (e.key === 'Backspace' && !text && value.length) onChange(value.slice(0, -1));
  };
  const open = suggestions.filter((s) => !value.includes(s));
  return (
    <div className="flex flex-col gap-2">
      <div className="flex min-h-9 flex-wrap items-center gap-1.5 rounded-md border border-input bg-card px-2 py-1.5 shadow-xs focus-within:border-primary focus-within:ring-3 focus-within:ring-primary/15">
        {value.map((v) => (
          <span key={v} className="inline-flex items-center gap-1 rounded-[5px] bg-soft py-0.5 pl-2 pr-1 text-[12.5px] font-medium text-accent-foreground">
            {v}
            <button type="button" aria-label={`Remove ${v}`} onClick={() => onChange(value.filter((x) => x !== v))} className="rounded p-0.5 hover:bg-accent"><X className="size-3" /></button>
          </span>
        ))}
        <input value={text} onChange={(e) => change(e.target.value)} onKeyDown={onKey} onBlur={() => add(text)} placeholder={value.length ? '' : placeholder} className="min-w-[8rem] flex-1 bg-transparent px-1 text-[14px] outline-none placeholder:text-muted-foreground/70" />
      </div>
      {open.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {open.slice(0, 10).map((s) => (
            <button key={s} type="button" onClick={() => add(s)} className="rounded-[5px] border border-dashed border-border-strong px-2 py-0.5 text-[12.5px] text-muted-foreground hover:border-primary hover:text-primary">+ {s}</button>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------------- Display ---------------- */
type Tone = 'neutral' | 'primary' | 'success' | 'warning' | 'error' | 'info';
const TONE: Record<Tone, string> = {
  neutral: 'bg-muted text-muted-foreground',
  primary: 'bg-soft text-accent-foreground',
  success: 'bg-success-soft text-success',
  warning: 'bg-warning-soft text-warning',
  error: 'bg-error-soft text-error',
  info: 'bg-info-soft text-primary',
};
const DOT: Record<Tone, string> = { neutral: 'bg-muted-foreground/60', primary: 'bg-primary', success: 'bg-success', warning: 'bg-warning', error: 'bg-error', info: 'bg-primary' };

export function Status({ tone = 'neutral', children, dot = true, className }: { tone?: Tone; children: ReactNode; dot?: boolean; className?: string }) {
  return (
    <span className={cx('inline-flex h-[22px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[5px] px-2 text-[12px] font-semibold', TONE[tone], className)}>
      {dot && <span className={cx('size-1.5 rounded-full', DOT[tone])} />}
      {children}
    </span>
  );
}

export function Tag({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cx('inline-flex h-[22px] items-center rounded-[5px] border border-border px-1.5 text-[12px] font-medium text-muted-foreground', className)}>{children}</span>;
}

const AVATAR_TONES = ['#5145CD', '#16866B', '#B7791F', '#2F7FC1', '#8A4FB8', '#C2546A', '#3F7D5A'];
export function Avatar({ name, src, size = 28, className }: { name?: string | null; src?: string | null; size?: number; className?: string }) {
  const n = name || '?';
  const tone = AVATAR_TONES[[...n].reduce((a, c) => a + c.charCodeAt(0), 0) % AVATAR_TONES.length];
  if (src) return <img src={src} alt="" className={cx('shrink-0 rounded-md bg-card object-contain', className)} style={{ width: size, height: size }} />;
  return (
    <span aria-hidden className={cx('inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white', className)} style={{ width: size, height: size, background: tone, fontSize: Math.max(10, size * 0.38) }}>
      {initials(n)}
    </span>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded border border-border bg-muted px-1 text-[11px] font-semibold text-muted-foreground">{children}</kbd>;
}

export function Divider({ className }: { className?: string }) {
  return <div className={cx('h-px bg-border', className)} />;
}

/** Inline empty state: a sentence and the next step, no illustration. */
export function Empty({ icon, title, children, action, className }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cx('flex flex-col items-center justify-center gap-2 px-6 py-10 text-center', className)}>
      {icon && <div className="mb-1 flex size-9 items-center justify-center rounded-lg bg-muted text-muted-foreground">{icon}</div>}
      <p className="t-section">{title}</p>
      {children && <p className="max-w-sm text-[13px] text-muted-foreground">{children}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function ErrorNote({ children, onRetry }: { children: ReactNode; onRetry?: () => void }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-md border border-error/25 bg-error-soft px-3 py-2 text-[13px] text-error" role="alert">
      <span>{children}</span>
      {onRetry && <button className="font-semibold underline-offset-2 hover:underline" onClick={onRetry}>Retry</button>}
    </div>
  );
}

export function Notice({ tone = 'info', title, children, action }: { tone?: 'info' | 'warning' | 'success' | 'error'; title?: string; children?: ReactNode; action?: ReactNode }) {
  const t = { info: 'border-primary/20 bg-info-soft', warning: 'border-warning/25 bg-warning-soft', success: 'border-success/25 bg-success-soft', error: 'border-error/25 bg-error-soft' }[tone];
  return (
    <div className={cx('flex items-start justify-between gap-4 rounded-lg border px-3.5 py-3', t)}>
      <div className="text-[13px] leading-[1.5]">
        {title && <p className="font-semibold text-foreground">{title}</p>}
        {children && <div className="text-foreground/80">{children}</div>}
      </div>
      {action}
    </div>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cx('size-4 animate-spin text-muted-foreground', className)} aria-label="Loading" />;
}

/** Underline tabs used inside a page. */
export function Tabs<T extends string>({ value, onChange, items, className }: { value: T; onChange: (v: T) => void; items: Array<{ value: T; label: string; count?: number | null }>; className?: string }) {
  return (
    <div role="tablist" className={cx('flex items-center gap-5 overflow-x-auto border-b border-border scrollbar-thin', className)}>
      {items.map((it) => (
        <button
          key={it.value} role="tab" aria-selected={value === it.value} onClick={() => onChange(it.value)}
          className={cx('-mb-px flex h-10 shrink-0 items-center gap-1.5 border-b-2 text-[13.5px] font-semibold transition-colors', value === it.value ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground')}
        >
          {it.label}
          {it.count != null && it.count > 0 && <span className={cx('rounded-full px-1.5 text-[11px] tabular', value === it.value ? 'bg-soft text-accent-foreground' : 'bg-muted')}>{it.count}</span>}
        </button>
      ))}
    </div>
  );
}

/** Compact segmented control for view switches (week/month, list/board). */
export function Segmented<T extends string>({ value, onChange, items, size = 'sm' }: { value: T; onChange: (v: T) => void; items: Array<{ value: T; label: ReactNode; title?: string }>; size?: 'sm' | 'xs' }) {
  return (
    <div className="inline-flex rounded-md border border-border bg-muted p-0.5">
      {items.map((it) => (
        <button key={it.value} type="button" title={it.title} aria-pressed={value === it.value} onClick={() => onChange(it.value)}
          className={cx('inline-flex items-center gap-1.5 rounded-[5px] font-semibold transition-colors', size === 'xs' ? 'h-6 px-2 text-[12px]' : 'h-7 px-2.5 text-[12.5px]', value === it.value ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
          {it.label}
        </button>
      ))}
    </div>
  );
}

/** Score meter for 0–100 values (fit, intent, confidence). */
export function Meter({ value, label, noTitle }: { value: number | null | undefined; label?: string; noTitle?: boolean }) {
  if (value == null) return <span className="text-[12.5px] text-muted-foreground">—</span>;
  const tone = value >= 70 ? 'bg-success' : value >= 45 ? 'bg-warning' : 'bg-muted-foreground/50';
  return (
    <span className="inline-flex items-center gap-2" title={noTitle ? undefined : label ? `${label}: ${value}/100` : `${value}/100`}>
      <span className="h-1.5 w-12 overflow-hidden rounded-full bg-muted"><span className={cx('block h-full rounded-full', tone)} style={{ width: `${Math.max(4, value)}%` }} /></span>
      <span className="text-[12.5px] font-semibold tabular">{value}</span>
    </span>
  );
}
