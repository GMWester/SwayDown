// How saved videos belong together.

import type { DownloadItem } from '../../../../packages/downloads/src/queue.ts';

export interface Shelf {
  /** The playlist, or null for videos saved one by one. */
  title: string | null;
  items: DownloadItem[];
}

/** Everything that was saved: playlists in their own order, the rest newest first. */
export function shelves(downloads: DownloadItem[]): Shelf[] {
  const saved = downloads.filter(({ state }) => state === 'done');
  const playlists = new Map<string, DownloadItem[]>();
  for (const item of saved) {
    if (item.playlist !== null) playlists.set(item.playlist, [...(playlists.get(item.playlist) ?? []), item]);
  }
  const single = saved.filter(({ playlist }) => playlist === null);
  return [
    ...(single.length ? [{ title: null, items: single }] : []),
    ...[...playlists].map(([title, items]) => ({ title, items: items.sort((a, b) => (a.place ?? 0) - (b.place ?? 0)) })),
  ];
}

/** What comes before and after a video in its playlist, leaving out files that are gone. */
export function neighbours(item: DownloadItem, downloads: DownloadItem[]): { before: DownloadItem | null; after: DownloadItem | null } {
  const shelf = item.playlist === null ? undefined : shelves(downloads).find(({ title }) => title === item.playlist);
  const items = (shelf?.items ?? []).filter((one) => !one.missing || one.id === item.id);
  const at = items.findIndex(({ id }) => id === item.id);
  return { before: items[at - 1] ?? null, after: at < 0 ? null : (items[at + 1] ?? null) };
}
