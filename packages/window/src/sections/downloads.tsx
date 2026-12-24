// What is being saved, and what has been.

import { memo } from 'preact/compat';
import { useState } from 'preact/hooks';
import { bytes } from '../../../core/src/format.ts';
import { parseYouTubeUrl } from '../../../core/src/youtube-url.ts';
import type { WindowState } from '../contract.ts';
import { Glyph } from '../glyphs.tsx';
import { AskedPicture, pictureOf, Seen } from '../saved.tsx';
import { sway } from '../sway.ts';

type Item = WindowState['downloads'][number];

const ACTIVE = ['waiting', 'preparing', 'downloading', 'saving'];
/** How many rows of each kind show before somebody asks for all of them. */
const MOST_WAITING = 10;
const MOST_ENDED = 60;

export function DownloadsSection({ state }: { state: WindowState }) {
  const { downloads, paused, heldUp } = state;
  const phone = state.platform === 'android';
  const active = downloads.filter((item) => ACTIVE.includes(item.state));
  const running = active.filter((item) => item.state !== 'waiting');
  // The list is newest first, and the oldest gets the next turn.
  const waiting = active.filter((item) => item.state === 'waiting').reverse();
  const ended = downloads.filter((item) => !ACTIVE.includes(item.state));
  return (
    <div class="section" role="tabpanel" aria-labelledby="tab-downloads">
      {!downloads.length && (
        <div class="tell">
          <h1>No downloads yet</h1>
          <p>{phone ? 'Open a video and press the arrow below it.' : 'Open a video and press the arrow at the top.'} What you save shows up here, and plays without internet too.</p>
        </div>
      )}
      {active.length > 1 && (
        <div class="items-head">
          <span>{active.length} on their way</span>
          <button class="word" onClick={() => sway.stopAllDownloads()}>
            Stop all
          </button>
        </div>
      )}
      {(paused || (heldUp > 1 && !active.length)) && (
        <div class="paused">
          <p>{paused?.message ?? `${heldUp} downloads stopped when SwayDown was closed.`}</p>
          <button class="plain" onClick={() => sway.goOnDownloading()}>
            Go on
          </button>
        </div>
      )}
      <Rows items={running} most={Infinity} phone={phone} />
      <Rows items={waiting} most={MOST_WAITING} more="waiting" phone={phone} />
      <Rows items={ended} most={MOST_ENDED} more="earlier ones" phone={phone} />
    </div>
  );
}

function Rows({ items, most, more, phone }: { items: Item[]; most: number; more?: string; phone: boolean }) {
  const [all, setAll] = useState(false);
  if (!items.length) return null;
  const shown = all ? items : items.slice(0, most);
  return (
    <>
      <ul class="items">
        {shown.map((item) => (
          <Row key={item.id} item={item} phone={phone} />
        ))}
      </ul>
      {items.length > shown.length && (
        <button class="word" onClick={() => setAll(true)}>
          Show {items.length - shown.length} more {more}
        </button>
      )}
    </>
  );
}

/** Every update brings a new copy of the whole list, so rows are compared by what is in them. */
const Row = memo(RowOf, (before: { item: Item }, after: { item: Item }) => JSON.stringify(before.item) === JSON.stringify(after.item));

function RowOf({ item, phone }: { item: Item; phone: boolean }) {
  const { id, title, state } = item;
  const target = parseYouTubeUrl(item.url);
  // The saved one works without a connection as well.
  const source = item.picture ? pictureOf(item) : target?.kind === 'video' ? `https://i.ytimg.com/vi/${target.videoId}/mqdefault.jpg` : null;
  const picture = item.picture && phone ? <AskedPicture item={item} /> : source && <img src={source} alt="" loading="lazy" />;
  const button = (name: 'folder' | 'elsewhere' | 'stop' | 'close', label: string, act: () => unknown) => (
    <button class="round" aria-label={label} title={label} onClick={act}>
      <Glyph name={name} />
    </button>
  );
  const forget = button('close', `Take ${title} off the list`, () => sway.forgetDownload(id));
  return (
    <li class="item">
      {state === 'done' && !item.missing ? (
        <button class="shot" aria-label={`Watch ${title}`} title="Watch" onClick={() => sway.watchDownload(id)}>
          {picture}
          <Seen item={item} />
        </button>
      ) : (
        <div class="shot">{picture}</div>
      )}
      <h3>{title}</h3>
      {ACTIVE.includes(state) && <Progress item={item} stop={button('stop', `Stop ${title}`, () => sway.stopDownload(id))} />}
      {state === 'done' && (
        <>
          {item.missing ? (
            <span class="wrong">The file was moved or deleted.</span>
          ) : (
            <span class="facts">{[item.label, item.bytes !== null && bytes(item.bytes)].filter(Boolean).join(', ')}</span>
          )}
          {item.note && <span class="facts">{item.note}</span>}
          <div class="do">
            {!item.missing && button(phone ? 'elsewhere' : 'folder', phone ? `Open ${title} in another app` : `Show ${title} in its folder`, () => sway.showDownload(id))}
            {forget}
          </div>
        </>
      )}
      {(state === 'failed' || state === 'cancelled') && (
        <>
          {state === 'failed' ? (
            <span class="wrong">{item.problem?.message}</span>
          ) : (
            <span class="facts">{item.interrupted ? 'Stopped when SwayDown was closed' : 'Stopped'}</span>
          )}
          <div class="do">
            {(item.problem?.kind === 'needs-account' || item.problem?.kind === 'robot-check') && (
              <button class="word" onClick={() => sway.retryDownload(id, true)}>
                Use my account
              </button>
            )}
            <button class="word" aria-label={`Try again: ${title}`} onClick={() => sway.retryDownload(id)}>
              {item.interrupted ? 'Go on' : 'Try again'}
            </button>
            {forget}
          </div>
        </>
      )}
    </li>
  );
}

function Progress({ item, stop }: { item: Item; stop: preact.JSX.Element }) {
  const { state, done, total, speed, title } = item;
  const at = state === 'saving' ? 100 : total ? Math.min(100, (done / total) * 100) : 0;
  const words = {
    waiting: 'Waiting for its turn',
    preparing: 'Asking YouTube',
    saving: 'Putting the file together',
    downloading: total ? `${bytes(done)} of ${bytes(total)}${speed ? `, ${bytes(speed)}/s` : ''}` : bytes(done),
  }[state as 'waiting' | 'preparing' | 'saving' | 'downloading'];
  return (
    <>
      <div
        class={`sway ${state === 'waiting' ? '' : 'moving'}`}
        role="progressbar"
        aria-label={title}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(at)}
        style={`--at: ${state === 'preparing' ? 100 : at}%`}
      />
      <div class="do" style="justify-content: space-between">
        <span class="facts">{words}</span>
        {stop}
      </div>
    </>
  );
}
