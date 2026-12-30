/**
 * Facebook Page and Instagram feed previews: what the post will look like where it is published.
 * Instagram shows a square-cropped image and a caption cut after two lines; links in Instagram
 * captions are not clickable, which the preview says plainly.
 */
import { useState } from 'react';
import { Globe2, ThumbsUp, MessageCircle, Share2, Heart, Send, Bookmark, MoreHorizontal, Play, ImageOff } from 'lucide-react';
import { Avatar, cx } from './core';
import { renderCaption } from './LinkedInPreview';

interface P { author: string; avatarUrl?: string | null; caption: string; hashtags?: string[]; mediaUrl?: string | null; mediaKind?: 'image' | 'video'; mediaCount?: number; mediaPlaceholder?: string }

const tags = (h: string[] = []) => (h.length ? `\n\n${h.map((t) => `#${t}`).join(' ')}` : '');

function Media({ url, kind, square, placeholder, count = 1 }: { url?: string | null; kind?: 'image' | 'video'; square?: boolean; placeholder?: string; count?: number }) {
  if (!url) return placeholder ? <div className={cx('flex items-center justify-center gap-2 bg-muted px-6 text-center text-[12.5px] text-muted-foreground', square ? 'aspect-square' : 'aspect-[1.91/1]')}><ImageOff className="size-4 shrink-0" />{placeholder}</div> : null;
  return (
    <div className={cx('relative bg-black', square && 'aspect-square')}>
      {kind === 'video'
        ? <><video src={url} className={cx('w-full', square ? 'h-full object-cover' : 'max-h-[520px] object-contain')} muted /><span className="absolute inset-0 flex items-center justify-center"><span className="flex size-12 items-center justify-center rounded-full bg-black/55 text-white"><Play className="size-5" /></span></span></>
        : <img src={url} alt="" className={cx('w-full', square ? 'h-full object-cover' : 'max-h-[520px] object-contain')} />}
      {count > 1 && <span className="absolute right-2 top-2 rounded-full bg-black/60 px-2 py-0.5 text-[11.5px] font-semibold text-white">1/{count}</span>}
    </div>
  );
}

export function FacebookPreview({ author, avatarUrl, caption, hashtags, mediaUrl, mediaKind, mediaCount, mediaPlaceholder }: P) {
  const [open, setOpen] = useState(false);
  const full = caption + tags(hashtags);
  const long = full.length > 280;
  return (
    <article className="overflow-hidden rounded-lg border border-border bg-card text-[14.5px] text-[#050505] shadow-sm dark:text-foreground">
      <header className="flex items-start gap-2 px-3 pt-3">
        <Avatar name={author} src={avatarUrl} size={40} className="rounded-full" />
        <div className="min-w-0 flex-1 leading-tight"><p className="truncate font-semibold">{author}</p><p className="mt-0.5 flex items-center gap-1 text-[12px] text-muted-foreground">Just now · <Globe2 className="size-3" /></p></div>
        <MoreHorizontal className="size-4 text-muted-foreground" />
      </header>
      <div className="whitespace-pre-wrap break-words px-3 pb-3 pt-2 leading-[1.4]">
        {open || !long ? renderCaption(full) : renderCaption(full.slice(0, 260), true, /\S/.test(full[260] ?? ''))}
        {long && !open && <button onClick={() => setOpen(true)} className="font-semibold text-muted-foreground hover:underline">… See more</button>}
      </div>
      <Media url={mediaUrl} kind={mediaKind} placeholder={mediaPlaceholder} count={mediaCount} />
      <footer className="grid grid-cols-3 border-t border-border px-2 py-1 text-[13px] font-semibold text-muted-foreground">
        {[[ThumbsUp, 'Like'], [MessageCircle, 'Comment'], [Share2, 'Share']].map(([I, l]: any) => <span key={l} className="flex items-center justify-center gap-1.5 py-1.5"><I className="size-4" />{l}</span>)}
      </footer>
    </article>
  );
}

export function InstagramPreview({ author, avatarUrl, caption, hashtags, mediaUrl, mediaKind, mediaCount, mediaPlaceholder }: P) {
  const [open, setOpen] = useState(false);
  const full = caption + tags(hashtags);
  const first = full.split('\n').slice(0, 2).join(' ');
  const long = full.length > 125 || full.split('\n').length > 2;
  const handle = author.replace(/^@/, '');
  return (
    <article className="overflow-hidden rounded-lg border border-border bg-card text-[14px] text-[#0C1014] shadow-sm dark:text-foreground">
      <header className="flex items-center gap-2.5 px-3 py-2.5">
        <span className="rounded-full bg-[linear-gradient(45deg,#F58529,#DD2A7B,#8134AF)] p-[2px]"><Avatar name={handle} src={avatarUrl} size={30} className="rounded-full ring-2 ring-card" /></span>
        <p className="min-w-0 flex-1 truncate text-[13.5px] font-semibold">{handle}</p>
        <MoreHorizontal className="size-4" />
      </header>
      <Media url={mediaUrl} kind={mediaKind} square placeholder={mediaPlaceholder ?? 'Instagram needs an image or a video'} count={mediaCount} />
      <div className="flex items-center gap-3.5 px-3 pt-2.5"><Heart className="size-[22px]" /><MessageCircle className="size-[22px]" /><Send className="size-[22px]" /><Bookmark className="ml-auto size-[22px]" /></div>
      <p className="whitespace-pre-wrap break-words px-3 pb-3 pt-2 leading-[1.4]">
        <span className="font-semibold">{handle}</span>{' '}
        {open || !long ? full : first.slice(0, 125)}
        {long && !open && <button onClick={() => setOpen(true)} className="text-muted-foreground">… more</button>}
      </p>
    </article>
  );
}
