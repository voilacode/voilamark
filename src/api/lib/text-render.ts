/**
 * Text → transparent PNG using real font outlines (opentype.js) and Sharp. Independent of system
 * fonts, so video subtitles look the same on a laptop and in a minimal production container.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import opentype from 'opentype.js';
import sharp from 'sharp';

const require = createRequire(import.meta.url);
const fonts = new Map<string, opentype.Font>();

function font(weight: 600 | 700 = 600) {
  const key = String(weight);
  if (!fonts.has(key)) {
    const dir = path.dirname(require.resolve('@fontsource/plus-jakarta-sans/package.json'));
    const b = fs.readFileSync(path.join(dir, 'files', `plus-jakarta-sans-latin-${weight}-normal.woff`));
    fonts.set(key, opentype.parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer));
  }
  return fonts.get(key)!;
}

export function wrap(text: string, size: number, maxWidth: number, weight: 600 | 700 = 600): string[] {
  const f = font(weight);
  const lines: string[] = [];
  let line = '';
  for (const word of text.replace(/\s+/g, ' ').trim().split(' ')) {
    const tryLine = line ? `${line} ${word}` : word;
    if (f.getAdvanceWidth(tryLine, size) > maxWidth && line) { lines.push(line); line = word; } else line = tryLine;
  }
  if (line) lines.push(line);
  return lines;
}

/** A caption plate: white text on a dark rounded box, centred near the bottom of a W×H frame. */
export async function captionOverlay(text: string, W: number, H: number): Promise<Buffer> {
  const size = Math.round(Math.min(W, H) * 0.045);
  const maxW = W * 0.8;
  const lines = wrap(text, size, maxW, 600).slice(0, 3);
  const f = font(600);
  const lh = size * 1.3;
  const widths = lines.map((l) => f.getAdvanceWidth(l, size));
  const boxW = Math.max(...widths) + size * 1.4;
  const boxH = lines.length * lh + size * 0.9;
  const bx = (W - boxW) / 2;
  const by = H - boxH - H * 0.07;
  const paths = lines.map((l, i) => f.getPath(l, (W - widths[i]) / 2, by + size * 0.45 + (i + 1) * lh - lh * 0.28, size).toPathData(2)).join(' ');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect x="${bx}" y="${by}" width="${boxW}" height="${boxH}" rx="${size * 0.35}" fill="#0B1220" fill-opacity="0.78"/><path d="${paths}" fill="#FFFFFF"/></svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

/** Large centred title text (used on the logo end card). */
export async function titleOverlay(text: string, W: number, H: number, y: number, color = '#FFFFFF'): Promise<Buffer> {
  const size = Math.round(Math.min(W, H) * 0.05);
  const f = font(700);
  const lines = wrap(text, size, W * 0.8, 700).slice(0, 2);
  const lh = size * 1.25;
  const paths = lines.map((l, i) => f.getPath(l, (W - f.getAdvanceWidth(l, size)) / 2, y + (i + 1) * lh, size).toPathData(2)).join(' ');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><path d="${paths}" fill="${color}"/></svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}
