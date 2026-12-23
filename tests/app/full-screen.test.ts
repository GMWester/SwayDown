import assert from 'node:assert/strict';
import { appTest, html, launchApp, until, type Running } from './harness.ts';

/**
 * YouTube's player in full screen, as far as it matters here: its controls, and below them a row of
 * suggestions that sticks out at the bottom edge until somebody scrolls down to it.
 */
const PLAYER = `
  <style>
    #movie_player { position: fixed; inset: 0; overflow: hidden; background: #123; }
    .ytp-gradient-bottom { position: absolute; inset: 0; background: linear-gradient(transparent, black); }
    .ytp-chrome-bottom { position: absolute; left: 12px; right: 12px; height: 72px; bottom: calc(var(--ytp-grid-peek-height) + var(--ytp-grid-scroll-percentage) * 100%); }
    .ytp-fullscreen-grid { position: absolute; left: 0; width: 100%; height: 100%; top: calc(100% - var(--ytp-grid-peek-height) - var(--ytp-grid-scroll-percentage) * 100%); background: #456; }
  </style>
  <div id="movie_player" class="html5-video-player ytp-fullscreen ytp-fullscreen-grid-peeking" style="--ytp-grid-peek-height: 60px; --ytp-grid-scroll-percentage: 0">
    <div class="ytp-gradient-bottom"></div>
    <div class="ytp-chrome-bottom"></div>
    <div class="ytp-fullscreen-grid"></div>
  </div>`;

/** How far the suggestions stick out, and how far the controls are from the edge. */
const look = (it: Running) =>
  it.youtube.evaluate(() => {
    const at = (name: string) => document.querySelector(`.${name}`)!.getBoundingClientRect();
    return {
      suggestions: Math.round(innerHeight - at('ytp-fullscreen-grid').top),
      controls: Math.round(innerHeight - at('ytp-chrome-bottom').bottom),
      dimmed: document.querySelector('.ytp-gradient-bottom')!.checkVisibility(),
    };
  });

async function watching(run: (it: Running) => Promise<void>, settings: Record<string, unknown> = {}): Promise<void> {
  const it = await launchApp({ site: () => html(PLAYER), settings });
  try {
    await it.youtube.goto('https://www.youtube.com/watch?v=aqz-KE-bpKQ');
    await run(it);
  } finally {
    await it.close();
  }
}

appTest('no suggestions stick out at the bottom of a video that fills the screen', () =>
  watching(async (it) => {
    assert.deepEqual(await look(it), { suggestions: 0, controls: 0, dimmed: false });

    // Scrolling down still opens them.
    const half = await it.youtube.evaluate(() => {
      const player = document.getElementById('movie_player')!;
      player.classList.add('ytp-grid-scrolling');
      player.style.setProperty('--ytp-grid-scroll-percentage', '0.5');
      return Math.round(innerHeight / 2);
    });
    assert.deepEqual(await look(it), { suggestions: half, controls: half, dimmed: true });
  }));

appTest('only full screen is changed, and only while somebody wants it', () =>
  watching(async (it) => {
    const panel = await it.panel('Settings');
    const wanted = panel.getByRole('switch', { name: /Nothing but the video in full screen/ });
    assert.equal(await wanted.isChecked(), true);
    await wanted.click();
    await until(async () => (await look(it)).suggestions === 60, 'them to come back');
    await wanted.click();
    await until(async () => (await look(it)).suggestions === 0, 'them to go');
    await it.youtube.evaluate(() => document.getElementById('movie_player')!.classList.remove('ytp-fullscreen'));
    assert.equal((await look(it)).suggestions, 60, 'a player in the window is left alone');
  }));

appTest('whoever switched it off has YouTube as it is from the start', () =>
  watching(async (it) => {
    assert.deepEqual(await look(it), { suggestions: 60, controls: 60, dimmed: true });
  }, { page: { plainFullScreen: false } }));
