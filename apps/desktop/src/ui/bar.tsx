// The strip above YouTube, and what shows in YouTube's place: a saved video, or all of them when
// YouTube can't be reached.

import { render } from 'preact';
import { useEffect } from 'preact/hooks';
import type { AppState, Section } from '../shared/contract.ts';
import '../../../../packages/window/src/theme.css';
import './bar.css';
import { Glyph, Mark } from '../../../../packages/window/src/glyphs.tsx';
import { Library } from './library.tsx';
import { Player } from './player.tsx';
import { sway, useAppState } from './sway.ts';
import { followTopEdge } from '../../../../packages/page/src/isolated/top-edge.ts';

const ACTIVE = ['waiting', 'preparing', 'downloading', 'saving'];

function Downloads({ downloads, open }: { downloads: AppState['downloads']; open: boolean }) {
  const active = downloads.filter(({ state }) => ACTIVE.includes(state));
  const name = active.length ? `${active.length} download${active.length === 1 ? '' : 's'} running` : 'Downloads';
  const total = active.reduce((sum, item) => sum + (item.total ?? 0), 0);
  const done = active.reduce((sum, item) => sum + (item.total ? item.done : 0), 0);
  const around = 2 * Math.PI * 14;
  return (
    <button class={`round ${active.length ? 'running' : ''}`} aria-label={name} title={name} aria-pressed={open} onClick={() => sway.openPanel('downloads')}>
      <Glyph name="list" />
      {active.length > 0 && (
        <svg class="ring" viewBox="0 0 32 32" aria-hidden="true">
          <circle cx="16" cy="16" r="14" stroke-opacity="0.25" />
          <circle cx="16" cy="16" r="14" stroke-dasharray={around} stroke-dashoffset={around * (1 - (total ? done / total : 0))} />
        </svg>
      )}
    </button>
  );
}

function Bar() {
  const state = useAppState();
  // Somebody ended full screen for the window, so a video that filled it has to end it as well.
  const full = state?.fullScreen ?? false;
  useEffect(() => {
    if (!full && document.fullscreenElement) void document.exitFullscreen();
  }, [full]);
  // Moving about on the bar is not leaving it.
  useEffect(() => followTopEdge((atTop) => void sway.setAtTop(atTop), 60), []);
  if (!state) return null;
  const { navigation, notice, trouble, connecting, panel, blocking, downloads, onScreen, playing, fullScreen, bare } = state;
  const watched = downloads.find(({ id }) => id === playing);
  const download = onScreen === 'playlist' ? 'Download this playlist' : 'Download this video';
  const toggle = (section: Section) => (panel === section ? sway.closePanel() : sway.openPanel(section));
  return (
    <>
      <header hidden={bare}>
        <button class="round" aria-label="Back" title="Back" disabled={!navigation.back} onClick={() => sway.back()}>
          <Glyph name="back" />
        </button>
        <button class="round" aria-label="Forward" title="Forward" disabled={!navigation.forward} onClick={() => sway.forward()}>
          <Glyph name="forward" />
        </button>
        <button class="round" aria-label="Reload" title="Reload" onClick={() => sway.reload()}>
          <Glyph name="reload" />
        </button>
        <div class="grow" />
        {notice && (
          <div class="notice" role="status" title={notice.detail}>
            <span>{notice.text}</span>
            <button class="round" aria-label="Close message" onClick={() => sway.closeNotice()}>
              <Glyph name="close" />
            </button>
          </div>
        )}
        {(onScreen === 'video' || playing) && (
          <button class="round" aria-label="Pop the video out" title="Pop the video out" onClick={() => sway.popOut()}>
            <Glyph name="float" />
          </button>
        )}
        <button class="round own" aria-label={download} title={download} aria-pressed={panel === 'download'} onClick={() => (panel === 'download' ? sway.closePanel() : sway.look())}>
          <Mark />
        </button>
        <Downloads downloads={downloads} open={panel === 'downloads'} />
        <button
          class="count"
          aria-label={blocking.enabled ? `${blocking.blocked} blocked` : 'Nothing is blocked'}
          title={blocking.enabled ? 'Ads and trackers blocked since you opened SwayDown' : 'Blocking is off'}
          aria-pressed={panel === 'blocking'}
          onClick={() => toggle('blocking')}
        >
          <Glyph name="shield" />
          {blocking.enabled ? blocking.blocked || '' : 'Off'}
        </button>
        {fullScreen && (
          <button class="round" aria-label="Leave full screen" title="Leave full screen" onClick={() => sway.leaveFullScreen()}>
            <Glyph name="leave" />
          </button>
        )}
        <button class="round" aria-label="Settings" title="Settings" aria-pressed={panel === 'settings'} onClick={() => toggle('settings')}>
          <Glyph name="sliders" />
        </button>
      </header>
      {watched ? <Player key={watched.id} item={watched} downloads={downloads} home={trouble ? 'your videos' : 'YouTube'} /> : trouble && <Library trouble={trouble} connecting={connecting} downloads={downloads} />}
    </>
  );
}

render(<Bar />, document.body);
