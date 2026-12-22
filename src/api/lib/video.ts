/**
 * Marketing video rendering with FFmpeg: image scenes with gentle motion, subtitles, and a logo end
 * card in the brand colour. Rendering is local and free; no generative video provider is involved.
 * (A premium generative provider such as Runway can be added behind its own adapter once a key and
 * budget are approved; it is disabled by default.)
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp, { type OverlayOptions } from 'sharp';
import { captionOverlay, titleOverlay } from './text-render.js';
import { env } from './env.js';

export const VIDEO_SIZES: Record<string, [number, number]> = { '1:1': [1080, 1080], '4:5': [1080, 1350], '9:16': [1080, 1920], '16:9': [1920, 1080] };

export function runFfmpeg(args: string[], timeoutMs = 300_000): Promise<void> {
  return new Promise((resolve, reject) => {
    const p = spawn(env.ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    p.stderr.on('data', (d) => { err += d.toString(); if (err.length > 4000) err = err.slice(-4000); });
    const t = setTimeout(() => { p.kill('SIGKILL'); reject(new Error('FFmpeg timed out')); }, timeoutMs);
    p.on('error', (e) => { clearTimeout(t); reject(new Error(`FFmpeg could not start (${e.message}). Install FFmpeg or set FFMPEG_PATH.`)); });
    p.on('close', (code) => { clearTimeout(t); code === 0 ? resolve() : reject(new Error(`FFmpeg failed: ${err.trim().split('\n').slice(-2).join(' ')}`)); });
  });
}

export interface RenderScene { image: Buffer | null; text: string; durationSec: number }
export interface RenderInput { aspect: string; scenes: RenderScene[]; subtitles: boolean; outro: { color: string; logo: Buffer | null; line?: string } | null }

export async function renderVideo(input: RenderInput): Promise<Buffer> {
  const [W, H] = VIDEO_SIZES[input.aspect] ?? VIDEO_SIZES['1:1'];
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'vm-video-'));
  const fps = 30;
  try {
    const parts: string[] = [];
    for (let i = 0; i < input.scenes.length; i++) {
      const s = input.scenes[i];
      const bg = path.join(dir, `bg${i}.png`);
      const base = s.image ? sharp(s.image).resize(W, H, { fit: 'cover', position: 'attention' }) : sharp({ create: { width: W, height: H, channels: 3, background: '#141C2C' } });
      await base.png().toFile(bg);
      const frames = Math.round(s.durationSec * fps);
      const out = path.join(dir, `scene${i}.mp4`);
      const zoomIn = i % 2 === 0;
      const zoom = zoomIn ? `min(1+0.10*on/${frames},1.10)` : `max(1.10-0.10*on/${frames},1)`;
      const inputs = ['-loop', '1', '-framerate', String(fps), '-t', String(s.durationSec), '-i', bg];
      let filter = `[0]scale=${W * 2}:${H * 2},zoompan=z='${zoom}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=${W}x${H}:fps=${fps},format=yuv420p[v0]`;
      if (input.subtitles && s.text.trim()) {
        const cap = path.join(dir, `cap${i}.png`);
        await fs.writeFile(cap, await captionOverlay(s.text, W, H));
        inputs.push('-loop', '1', '-framerate', String(fps), '-t', String(s.durationSec), '-i', cap);
        filter += `;[1]format=rgba,fade=t=in:st=0.25:d=0.35:alpha=1[c];[v0][c]overlay=0:0:format=auto,format=yuv420p[v1]`;
      } else filter += ';[v0]null[v1]';
      filter += `;[v1]fade=t=in:st=0:d=0.25,fade=t=out:st=${Math.max(0, s.durationSec - 0.25)}:d=0.25[out]`;
      await runFfmpeg([...inputs, '-filter_complex', filter, '-map', '[out]', '-r', String(fps), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-t', String(s.durationSec), out]);
      parts.push(out);
    }
    if (input.outro) {
      const card = path.join(dir, 'outro.png');
      const layers: OverlayOptions[] = [];
      if (input.outro.logo) {
        const logoW = Math.round(Math.min(W, H) * 0.42);
        const logo = await sharp(input.outro.logo).resize({ width: logoW, height: Math.round(H * 0.22), fit: 'inside' }).png().toBuffer();
        const m = await sharp(logo).metadata();
        const plate = await sharp({ create: { width: (m.width ?? logoW) + 80, height: (m.height ?? 100) + 60, channels: 4, background: '#FFFFFF' } }).composite([{ input: logo, top: 30, left: 40 }]).png().toBuffer();
        const pm = await sharp(plate).metadata();
        layers.push({ input: plate, top: Math.round(H * 0.42 - (pm.height ?? 0) / 2), left: Math.round((W - (pm.width ?? 0)) / 2) });
      }
      if (input.outro.line) layers.push({ input: await titleOverlay(input.outro.line, W, H, H * 0.6), top: 0, left: 0 });
      await sharp({ create: { width: W, height: H, channels: 3, background: input.outro.color } }).composite(layers).png().toFile(card);
      const out = path.join(dir, 'outro.mp4');
      await runFfmpeg(['-loop', '1', '-framerate', String(fps), '-t', '2.8', '-i', card, '-vf', `fade=t=in:st=0:d=0.5,format=yuv420p`, '-r', String(fps), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-t', '2.8', out]);
      parts.push(out);
    }
    const list = path.join(dir, 'list.txt');
    await fs.writeFile(list, parts.map((p) => `file '${p}'`).join('\n'));
    const final = path.join(dir, 'final.mp4');
    await runFfmpeg(['-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', '-movflags', '+faststart', final]);
    return await fs.readFile(final);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

export async function videoThumbnail(mp4: Buffer): Promise<Buffer> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'vm-thumb-'));
  try {
    const src = path.join(dir, 'v.mp4'); const out = path.join(dir, 't.jpg');
    await fs.writeFile(src, mp4);
    await runFfmpeg(['-ss', '0.8', '-i', src, '-frames:v', '1', '-q:v', '3', out]);
    return await fs.readFile(out);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
}

/** Checks an uploaded video with ffprobe: it must contain a video stream and last at most 10 minutes (LinkedIn's limit). */
export async function probeVideo(buf: Buffer): Promise<{ durationSec: number; width: number; height: number }> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'vm-probe-'));
  try {
    const src = path.join(dir, 'in');
    await fs.writeFile(src, buf);
    const probe = env.ffmpegPath.replace(/ffmpeg$/, 'ffprobe');
    const out: string = await new Promise((resolve, reject) => {
      const p = spawn(probe, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height:format=duration', '-of', 'json', src]);
      let o = ''; let e = '';
      p.stdout.on('data', (d) => { o += d; }); p.stderr.on('data', (d) => { e += d; });
      p.on('error', (err) => reject(new Error(`ffprobe could not start (${err.message})`)));
      p.on('close', (code) => (code === 0 ? resolve(o) : reject(new Error(e.trim() || 'Not a readable video file'))));
    });
    const j = JSON.parse(out);
    const st = j.streams?.[0];
    if (!st) throw new Error('This file has no video stream');
    const durationSec = Number(j.format?.duration ?? 0);
    if (!durationSec || durationSec > 600) throw new Error('Videos must be between 1 second and 10 minutes long');
    return { durationSec, width: st.width, height: st.height };
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
}
