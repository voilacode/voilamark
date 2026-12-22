/** VoilaMark identity: a check-mark "V" in an indigo tile, set beside a tight wordmark. */
export function LogoMark({ size = 24, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" className={className} aria-hidden>
      <rect width="32" height="32" rx="8" fill="#5145CD" />
      <path d="M8.5 10.5 14.2 22.5c.4.8 1.5.8 1.9 0L23.5 7.5" fill="none" stroke="#fff" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Logo({ tone = 'light', size = 24 }: { tone?: 'light' | 'dark'; size?: number }) {
  return (
    <span className="inline-flex items-center gap-2">
      <LogoMark size={size} />
      <span className={`text-[16px] font-bold tracking-[-0.02em] ${tone === 'light' ? 'text-white' : 'text-foreground'}`}>VoilaMark</span>
    </span>
  );
}
