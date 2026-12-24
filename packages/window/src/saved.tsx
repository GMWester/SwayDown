// What the panel, the library and the player show about a saved video.

import { useEffect, useState } from 'preact/hooks';
import type { WindowState } from './contract.ts';
import { sway } from './sway.ts';

export type Item = WindowState['downloads'][number];

export const pictureOf = ({ id }: Item) => `media/${id}/picture`;

const known = new Map<string, string>();

/** On a phone pages cannot read files, so the picture is asked for. */
export function AskedPicture({ item: { id } }: { item: Item }) {
  const [source, setSource] = useState(known.get(id));
  useEffect(() => {
    if (known.has(id)) return;
    void sway.picture(id).then((found) => {
      if (!found) return;
      known.set(id, found);
      setSource(found);
    });
  }, [id]);
  return source ? <img src={source} alt="" /> : null;
}

/** How much of it has been watched, as a line at the foot of its picture. */
export function Seen({ item: { position, seconds } }: { item: Item }) {
  if (!position || !seconds) return null;
  return <span class="seen" style={`width: ${Math.min(100, (position / seconds) * 100)}%`} />;
}
