/**
 * Realistic LinkedIn feed preview, used wherever a post is reviewed (studio, approvals, portal).
 * Shows what LinkedIn will show: the first lines of the caption with "…more", the media and the
 * enquiry link exactly as it will be published.
 */
import { useState } from 'react';
import { Globe2, ThumbsUp, MessageSquare, Repeat2, Send, Play, MoreHorizontal } from 'lucide-react';
import { Avatar, cx } from './core';

export function LinkedInPreview({ author, authorSub, avatarUrl, caption, hashtags = [], mediaUrl, mediaKind = 'image', mediaPlaceholder, compact, links = true }: {
  author: string; authorSub?: string; avatarUrl?: string | null; caption: string; hashtags?: string[]; mediaUrl?: string | null; mediaKind?: 'image' | 'video'; mediaPlaceholder?: string; compact?: boolean; links?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const full = caption + (hashtags.length ? `\n\n${hashtags.map((h) => `#${h}`).join(' ')}` : '');
  const lines = full.split('\n');
  const long = full.length > 210 || lines.length > 3;
  const shown = open || !long ? full : full.slice(0, Math.min(210, lines.slice(0, 3).join('\n').length));
  return (
    <article className={cx('overflow-hidden rounded-lg border border-border bg-card text-[14px] text-[#1D2226] shadow-sm dark:text-foreground', compact && 'text-[13px]')}>
      <header className="flex items-start gap-2 px-3 pt-3">
        <Avatar name={author} src={avatarUrl} size={compact ? 36 : 44} className="rounded-sm" />
        <div className="min-w-0 flex-1 leading-tight">
          <p className="truncate font-semibold">{author}</p>
          {authorSub && <p className="truncate text-[12px] text-muted-foreground">{authorSub}</p>}
          <p className="mt-0.5 flex items-center gap-1 text-[12px] text-muted-foreground">Now · <Globe2 className="size-3" /></p>
        </div>
        <MoreHorizontal className="size-4 text-muted-foreground" />
      </header>
      <div className="whitespace-pre-wrap break-words px-3 pb-2 pt-2 leading-[1.45]">
        {renderCaption(shown, links, /\S/.test(full[shown.length] ?? ''))}
        {long && !open && <>… <button onClick={() => setOpen(true)} className="text-muted-foreground hover:text-primary hover:underline">more</button></>}
      </div>
      {mediaUrl ? (
        mediaKind === 'video'
          ? <div className="relative bg-black"><video src={mediaUrl} controls className="max-h-[560px] w-full" /></div>
          : <img src={mediaUrl} alt="" className="block max-h-[640px] w-full bg-muted object-cover" />
      ) : mediaPlaceholder ? (
        <div className="flex aspect-[1.6] items-center justify-center bg-muted px-8 text-center text-[12.5px] text-muted-foreground">
          <span><Play className="mx-auto mb-2 size-5 opacity-0" />{mediaPlaceholder}</span>
        </div>
      ) : null}
      <footer className="flex items-center justify-around border-t border-border px-2 py-1 text-[12.5px] font-semibold text-muted-foreground">
        {[[ThumbsUp, 'Like'], [MessageSquare, 'Comment'], [Repeat2, 'Repost'], [Send, 'Send']].map(([I, l]: any) => (
          <span key={l} className="flex items-center gap-1.5 px-2 py-2"><I className="size-4" />{!compact && l}</span>
        ))}
      </footer>
    </article>
  );
}

/** Links and hashtags as they look in the feed. `cut` means the text stops mid-word, so a link at the end is incomplete and not clickable. */
export function renderCaption(text: string, links = true, cut = false) {
  const parts = text.split(/(https?:\/\/\S*[^\s.,;:!?)]|#[\p{L}\p{N}_]+)/u);
  const style = 'font-semibold text-[#0A66C2] dark:text-[#70B5F9]';
  return parts.map((p, i) => {
    const url = /^https?:\/\//.test(p);
    if (url && links && !(cut && !parts.slice(i + 1).join(''))) return <a key={i} href={p} target="_blank" rel="noreferrer noopener" className={cx(style, 'break-all underline underline-offset-2')}>{p}</a>;
    return url || /^#/.test(p) ? <span key={i} className={style}>{p}</span> : <span key={i}>{p}</span>;
  });
}
