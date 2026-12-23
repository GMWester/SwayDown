// What the panel, the library and the player show about a saved video.

import type { AppState } from '../shared/contract.ts';

export type Item = AppState['downloads'][number];

export const pictureOf = ({ id }: Item) => `media/${id}/picture`;

/** How much of it has been watched, as a line at the foot of its picture. */
export function Seen({ item: { position, seconds } }: { item: Item }) {
  if (!position || !seconds) return null;
  return <span class="seen" style={`width: ${Math.min(100, (position / seconds) * 100)}%`} />;
}
