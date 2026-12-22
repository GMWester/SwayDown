// What is being saved, and what has been.

import { bytes } from '../../../../../packages/core/src/format.ts';
import { parseYouTubeUrl } from '../../../../../packages/core/src/youtube-url.ts';
import type { AppState } from '../../shared/contract.ts';
import { Glyph } from '../glyphs.tsx';
import { sway } from '../sway.ts';

type Item = AppState['downloads'][number];

const ACTIVE = ['waiting', 'preparing', 'downloading', 'saving'];

export function DownloadsSection({ state }: { state: AppState }) {
  const { downloads } = state;
  const active = downloads.filter((item) => ACTIVE.includes(item.state));
  return (
    <div class="section" role="tabpanel" aria-labelledby="tab-downloads">
      {!downloads.length && (
        <div class="tell">
          <h1>No downloads yet</h1>
          <p>Open a video and press the arrow at the top. What you save shows up here, and plays without internet too.</p>
        </div>
      )}
      {active.length > 1 && (
        <div class="items-head">
          <span>{active.length} on their way</span>
          <button class="word" onClick={() => active.forEach(({ id }) => void sway.stopDownload(id))}>
            Stop all
          </button>
        </div>
      )}
      <ul class="items">
        {downloads.map((item) => (
          <Row key={item.id} item={item} />
        ))}
      </ul>
    </div>
  );
}

function Row({ item }: { item: Item }) {
  const { id, title, state } = item;
  const target = parseYouTubeUrl(item.url);
  const picture = target?.kind === 'video' && <img src={`https://i.ytimg.com/vi/${target.videoId}/mqdefault.jpg`} alt="" loading="lazy" />;
  const button = (name: 'folder' | 'stop' | 'close', label: string, act: () => unknown) => (
    <button class="round" aria-label={label} title={label} onClick={act}>
      <Glyph name={name} />
    </button>
  );
  const forget = button('close', `Take ${title} off the list`, () => sway.forgetDownload(id));
  return (
    <li class="item">
      {state === 'done' ? (
        <button class="shot" aria-label={`Watch ${title}`} title="Watch" onClick={() => sway.watchDownload(id)}>
          {picture}
        </button>
      ) : (
        <div class="shot">{picture}</div>
      )}
      <h3>{title}</h3>
      {ACTIVE.includes(state) && <Progress item={item} stop={button('stop', `Stop ${title}`, () => sway.stopDownload(id))} />}
      {state === 'done' && (
        <>
          <span class="facts">{[item.label, item.bytes !== null && bytes(item.bytes)].filter(Boolean).join(', ')}</span>
          {item.note && <span class="facts">{item.note}</span>}
          <div class="do">
            {button('folder', `Show ${title} in its folder`, () => sway.showDownload(id))}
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
