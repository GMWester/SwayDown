// The strip above YouTube, and what shows in YouTube's place when it can't be reached.

import { render } from 'preact';
import './bar.css';
import { sway, useAppState } from './sway.ts';

function Icon({ path }: { path: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d={path} />
    </svg>
  );
}

const ICONS = {
  back: 'M15 5l-7 7 7 7',
  forward: 'M9 5l7 7-7 7',
  reload: 'M20 12a8 8 0 1 1-2.5-5.8M20 4v4.5h-4.5',
  close: 'M6 6l12 12M18 6L6 18',
  shield: 'M12 3l7.5 3v5.5c0 4.6-3.1 8-7.5 9.5-4.4-1.5-7.5-4.9-7.5-9.5V6z',
};

function Bar() {
  const state = useAppState();
  if (!state) return null;
  document.documentElement.classList.toggle('dark', state.dark);
  const { navigation, notice, trouble } = state;
  return (
    <>
      <header>
        <button class="icon" aria-label="Back" title="Back" disabled={!navigation.back} onClick={() => sway.back()}>
          <Icon path={ICONS.back} />
        </button>
        <button class="icon" aria-label="Forward" title="Forward" disabled={!navigation.forward} onClick={() => sway.forward()}>
          <Icon path={ICONS.forward} />
        </button>
        <button class="icon" aria-label="Reload" title="Reload" onClick={() => sway.reload()}>
          <Icon path={ICONS.reload} />
        </button>
        <div class="grow" />
        {notice && (
          <div class="notice" role="status" title={notice.detail}>
            <span>{notice.text}</span>
            <button class="icon" aria-label="Close message" onClick={() => sway.closeNotice()}>
              <Icon path={ICONS.close} />
            </button>
          </div>
        )}
        <button class="shield" aria-label={`${state.blocking.blocked} blocked`} title="Ads and trackers blocked since you opened SwayDown">
          <Icon path={ICONS.shield} />
          {state.blocking.blocked || ''}
        </button>
      </header>
      {trouble && (
        <main>
          <h1>{trouble === 'offline' ? "You're offline" : "YouTube isn't answering"}</h1>
          <p>
            {trouble === 'offline'
              ? 'Connect to the internet to watch YouTube.'
              : 'Your connection works, but YouTube could not be reached.'}
          </p>
          <button class="solid" onClick={() => sway.tryAgain()}>
            Try again
          </button>
        </main>
      )}
    </>
  );
}

render(<Bar />, document.body);
