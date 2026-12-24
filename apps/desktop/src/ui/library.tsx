// The saved videos, in YouTube's place when it can't be reached.

import { useLayoutEffect, useState } from 'preact/hooks';
import { duration } from '../../../../packages/core/src/format.ts';
import type { AppState } from '../shared/contract.ts';
import { shelves } from '../../../../packages/downloads/src/shelves.ts';
import './library.css';
import { pictureOf, Seen, type Item } from '../../../../packages/window/src/saved.tsx';
import { sway } from './sway.ts';

/** From this many on, looking for one by eye takes too long. */
const MANY = 12;

export function Library({ trouble, connecting, downloads }: { trouble: NonNullable<AppState['trouble']>; connecting: boolean; downloads: Item[] }) {
  const back = useCameBack();
  const [wanted, setWanted] = useState('');
  const all = shelves(downloads);
  const count = all.reduce((sum, { items }) => sum + items.length, 0);
  const fits = ({ title, channel }: Item) => `${title} ${channel ?? ''}`.toLocaleLowerCase().includes(wanted.trim().toLocaleLowerCase());
  const shown = all.map(({ title, items }) => ({ title, items: items.filter(fits) })).filter(({ items }) => items.length);
  return (
    <main class="library">
      <div class="head">
        <div>
          <h1>{back ? "You're back online" : trouble === 'offline' ? "You're offline" : "YouTube isn't answering"}</h1>
          <p>
            {back
              ? 'YouTube is there again when you want it.'
              : count
                ? 'What you saved plays all the same.'
                : trouble === 'offline'
                  ? 'Connect to the internet to watch YouTube. Videos you download can be watched here without it.'
                  : 'Your connection works, but YouTube could not be reached.'}
          </p>
        </div>
        <button class={back || !count ? 'go' : ''} disabled={connecting} onClick={() => sway.tryAgain()}>
          {connecting ? 'Connecting' : back ? 'Go to YouTube' : 'Try again'}
        </button>
      </div>
      {count >= MANY && <input type="search" placeholder="Search your videos" aria-label="Search your videos" value={wanted} onInput={(event) => setWanted(event.currentTarget.value)} />}
      {wanted && !shown.length && <p>Nothing you saved is called that.</p>}
      {shown.map(({ title, items }) => (
        <section key={title}>
          {title !== null && <h2>{title}</h2>}
          <div class="cards">
            {items.map((item) => (
              <Card key={item.id} item={item} />
            ))}
          </div>
        </section>
      ))}
    </main>
  );
}

function Card({ item }: { item: Item }) {
  const { id, title, channel, seconds, missing } = item;
  return (
    <button class="card" aria-label={`Watch ${title}`} disabled={missing} onClick={() => sway.watchDownload(id)}>
      <span class="picture">
        {item.picture && <img src={pictureOf(item)} alt="" loading="lazy" />}
        {seconds !== null && <span class="time">{duration(seconds)}</span>}
        <Seen item={item} />
      </span>
      <b>{title}</b>
      <span class="by">{missing ? 'The file was moved or deleted' : channel}</span>
    </button>
  );
}

/** Whether the connection returned while this was on screen. */
function useCameBack(): boolean {
  const [back, setBack] = useState(false);
  // Before anything is drawn, or a connection that returns at that very moment goes unnoticed.
  useLayoutEffect(() => {
    const on = () => setBack(true);
    const off = () => setBack(false);
    addEventListener('online', on);
    addEventListener('offline', off);
    return () => {
      removeEventListener('online', on);
      removeEventListener('offline', off);
    };
  }, []);
  return back;
}
