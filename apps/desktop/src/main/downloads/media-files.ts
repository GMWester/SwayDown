// Finds saved videos again, and hands them to SwayDown's own player piece by piece.

import { createReadStream, existsSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';
import { Readable } from 'node:stream';
import type { Kept } from '../../../../../packages/downloads/src/host.ts';
import type { DownloadItem } from '../../../../../packages/downloads/src/queue.ts';

// ---- finding

/**
 * Gives a file two addresses: the full one, and the way there from the app's own folder. A portable
 * folder can move, and a drive can get another letter or name; then one of the two still leads there.
 */
export function remember(root: string, path: string): { path: string; near: string | null } {
  const way = relative(root, path);
  // From another drive on Windows there is no way there.
  return { path, near: isAbsolute(way) ? null : way.split(sep).join('/') };
}

export function findAgain(root: string, kept: Kept): string {
  if (typeof kept === 'string') return kept;
  const near = kept.near === null ? null : join(root, ...kept.near.split('/'));
  if (near && existsSync(near)) return near;
  if (existsSync(kept.path)) return kept.path;
  return near && !kept.near!.startsWith('..') ? near : kept.path;
}

// ---- handing out

/** Which bytes a request is about. Several parts at once are allowed to be answered with everything. */
export function byteRange(header: string | null, size: number): { start: number; end: number } | 'all' | 'invalid' {
  const asked = /^bytes=(\d*)-(\d*)$/.exec(header?.trim() ?? '');
  if (!asked) return 'all';
  const [, from = '', to = ''] = asked;
  if (!from && !to) return 'invalid';
  const start = from ? Number(from) : Math.max(0, size - Number(to));
  const end = from && to ? Math.min(Number(to), size - 1) : size - 1;
  return start > end || start >= size ? 'invalid' : { start, end };
}

/** Hands out what belongs to a saved video, for "video", "picture" and "subtitle/0". */
export async function serveDownload(item: DownloadItem | undefined, what: string, request: Request): Promise<Response> {
  const [part = '', number = ''] = what.split('/');
  const [file, type] =
    part === 'video'
      ? [item?.file, 'video/x-matroska']
      : part === 'picture'
        ? [item?.picture, 'image/jpeg']
        : part === 'subtitle'
          ? [item?.subtitles[Number(number)]?.file, 'text/vtt; charset=utf-8']
          : [];
  return file && type ? serveFile(file, type, request) : new Response('Not found', { status: 404 });
}

export async function serveFile(path: string, type: string, request: Request): Promise<Response> {
  let size: number;
  try {
    size = (await stat(path)).size;
  } catch {
    return new Response('Not found', { status: 404 });
  }
  const range = byteRange(request.headers.get('range'), size);
  const headers = { 'content-type': type, 'accept-ranges': 'bytes', 'cache-control': 'no-store' };
  if (range === 'invalid') return new Response(null, { status: 416, headers: { ...headers, 'content-range': `bytes */${size}` } });

  const { start, end } = range === 'all' ? { start: 0, end: size - 1 } : range;
  const body = size ? (Readable.toWeb(createReadStream(path, { start, end })) as ReadableStream) : null;
  return new Response(body, {
    status: range === 'all' ? 200 : 206,
    headers: {
      ...headers,
      'content-length': String(end - start + 1),
      ...(range === 'all' ? {} : { 'content-range': `bytes ${start}-${end}/${size}` }),
    },
  });
}
