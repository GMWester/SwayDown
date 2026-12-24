// Stands in for YouTube's video servers: the real downloader fetches real, tiny files from here.

import { readFileSync } from 'node:fs';
import { createServer, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import type { RawInfo } from '../../packages/core/src/video-options.ts';
import { captions, dubbed, onlyCombined } from '../fixtures/info.ts';

const media = (name: string) => readFileSync(join(import.meta.dirname, '../fixtures/media', name));

/** How a file is handed out: at once, a little at a time, hardly at all, cut off halfway the first time, or refused. */
export type Mood = 'normal' | 'slow' | 'crawl' | 'drop-once' | 'forbidden';

export async function startVideoServer() {
  const moods = new Map<string, Mood>();
  const asked: { path: string; range: string | null; cookie: string | null }[] = [];
  const dropped = new Set<string>();

  const server = createServer((request, response) => {
    const name = new URL(request.url ?? '/', 'http://x').pathname.slice(1);
    const range = request.headers.range ?? null;
    asked.push({ path: name, range, cookie: request.headers.cookie ?? null });
    const mood = moods.get(name) ?? 'normal';
    if (mood === 'forbidden') return void response.writeHead(403).end();
    let body: Buffer;
    try {
      body = media(name);
    } catch {
      return void response.writeHead(404).end();
    }
    const start = Number(/^bytes=(\d+)-/.exec(range ?? '')?.[1] ?? 0);
    // Nothing is left of it, as YouTube's servers put it.
    if (start >= body.length) return void response.writeHead(416, { 'content-range': `bytes */${body.length}` }).end();
    const part = body.subarray(start);
    response.writeHead(start || range ? 206 : 200, {
      'content-type': 'application/octet-stream',
      'accept-ranges': 'bytes',
      'content-length': part.length,
      ...(range ? { 'content-range': `bytes ${start}-${body.length - 1}/${body.length}` } : {}),
    });
    if (mood === 'slow') return void trickle(response, part, 1024);
    if (mood === 'crawl') return void trickle(response, part, 64);
    if (mood === 'drop-once' && !dropped.has(name)) {
      dropped.add(name);
      response.write(part.subarray(0, Math.floor(part.length / 2)), () => setTimeout(() => response.destroy(), 100));
      return;
    }
    response.end(part);
  });

  const listen = (port = 0) => new Promise<void>((done) => server.listen(port, '127.0.0.1', done));
  await listen();
  const { port } = server.address() as AddressInfo;
  const at = (name: string) => `http://127.0.0.1:${port}/${name}`;

  return {
    asked,
    moods,
    /** A video in two languages, with written and automatic subtitles and chapters. */
    video(): RawInfo {
      const info = dubbed();
      const files: Record<string, string> = { '137': 'picture.mp4', '251-1': 'sound-es.webm', '140-0': 'sound-en.m4a' };
      return {
        ...info,
        webpage_url: at('page'),
        thumbnail: at('thumbnail.jpg'),
        duration: 6,
        formats: info.formats!.filter(({ format_id }) => files[format_id]).map((format) => ({
          ...format,
          url: at(files[format.format_id]!),
          filesize: media(files[format.format_id]!).length,
          protocol: 'http',
        })),
        subtitles: { en: captions('en', 'English').map((track) => ({ ...track, url: at('en.srt') })) },
        automatic_captions: { 'es-orig': captions('es', 'Spanish').map((track) => ({ ...track, url: at('es.srt') })) },
        chapters: [{ start_time: 0, end_time: 3, title: 'Inicio' }, { start_time: 3, end_time: 6, title: 'Fin' }],
      };
    },
    /** An old video in one piece. */
    combined(): RawInfo {
      const info = onlyCombined();
      return { ...info, webpage_url: at('page'), thumbnail: null, duration: 6, formats: info.formats!.map((format) => ({ ...format, url: at('combined.mp4'), filesize: media('combined.mp4').length, protocol: 'http' })) };
    },
    async down() {
      server.closeAllConnections();
      await new Promise((done) => server.close(done));
    },
    up: () => listen(port),
  };
}

function trickle(response: ServerResponse, body: Buffer, piece: number): void {
  let sent = 0;
  const timer = setInterval(() => {
    if (sent >= body.length || response.destroyed) {
      clearInterval(timer);
      response.end();
      return;
    }
    response.write(body.subarray(sent, sent + piece));
    sent += piece;
  }, 100);
}
