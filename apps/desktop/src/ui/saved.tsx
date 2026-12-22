// What the panel, the library and the player share about saved videos.

import type { AppState } from '../shared/contract.ts';

export type Item = AppState['downloads'][number];

export const pictureOf = ({ id }: Item) => `media/${id}/picture`;

/** How much of it has been watched, as a line at the foot of its picture. */
export function Seen({ item: { position, seconds } }: { item: Item }) {
  if (!position || !seconds) return null;
  return <span class="seen" style={`width: ${Math.min(100, (position / seconds) * 100)}%`} />;
}

export interface Shelf {
  /** The playlist, or null for videos saved one by one. */
  title: string | null;
  items: Item[];
}

/** Everything that was saved: playlists in their own order, the rest newest first. */
export function shelves(downloads: Item[]): Shelf[] {
  const saved = downloads.filter(({ state }) => state === 'done');
  const playlists = new Map<string, Item[]>();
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
export function neighbours(item: Item, downloads: Item[]): { before: Item | null; after: Item | null } {
  const items = item.playlist === null ? [] : (shelves(downloads).find(({ title }) => title === item.playlist)?.items ?? []).filter((one) => !one.missing || one.id === item.id);
  const at = items.findIndex(({ id }) => id === item.id);
  return { before: items[at - 1] ?? null, after: at < 0 ? null : (items[at + 1] ?? null) };
}
