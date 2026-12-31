/**
 * Puts the enquiry form link next to the call to action in a caption. LinkedIn and Facebook posts are
 * plain text, so the address itself has to be written out; it cannot be hidden behind the words.
 */
const label = (cta: string) => cta.trim().replace(/[.!:\s]+$/, '') || 'Enquire here';

export function withCtaLink(caption: string, cta: string, url: string, previousUrl?: string): string {
  if (caption.includes(url)) return caption;
  if (previousUrl && caption.includes(previousUrl)) return caption.replace(previousUrl, url);
  const text = caption.trim();
  const l = label(cta);
  const bare = text.replace(/[.!:\s]+$/, '');
  // The caption already ends with the call to action: add the address to it instead of repeating it.
  if (bare.toLowerCase().endsWith(l.toLowerCase())) return `${bare}: ${url}`;
  return `${text ? `${text}\n\n` : ''}${l}: ${url}`;
}

export const withoutCtaLink = (caption: string, url: string) => caption.replace(`: ${url}`, '').replace(url, '').trimEnd();

/** Keeps the words before the link in step when the call to action is edited. */
export const renameCta = (caption: string, from: string, to: string, url: string) => caption.replace(`${label(from)}: ${url}`, `${label(to)}: ${url}`);

/** A link on this computer does not open for anyone else. */
export const isLocalUrl = (url: string) => /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])([:/]|$)/i.test(url);
