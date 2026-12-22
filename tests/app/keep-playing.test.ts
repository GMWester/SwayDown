import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { appTest, html, launchApp, temporaryFolder, until, type Running } from './harness.ts';

/** A player that behaves like YouTube's: it pauses when it thinks nobody is there, and asks. */
const page = html(`
  <video id="v" muted loop></video>
  <script>
    const canvas = document.createElement('canvas');
    const paint = canvas.getContext('2d');
    setInterval(() => { paint.fillStyle = '#' + (Math.random() * 4096 | 0).toString(16).padStart(3, '0'); paint.fillRect(0, 0, 300, 150); }, 40);
    const video = document.getElementById('v');
    video.srcObject = canvas.captureStream(25);
    video.play();
    window.events = [];
    // Where YouTube notes the last sign of life. It asks its question when this gets old.
    window._lact = Date.now() - 3 * 3600_000;
    window.idle = () => Date.now() - window._lact;
    document.addEventListener('visibilitychange', () => { events.push('document'); if (document.hidden) video.pause(); });
    window.addEventListener('visibilitychange', () => events.push('window'), true);
    document.onvisibilitychange = () => events.push('property');
    // What YouTube puts up after a while without a click.
    window.ask = () => {
      video.pause();
      document.body.insertAdjacentHTML('beforeend',
        '<ytd-popup-container><tp-yt-paper-dialog role="dialog"><yt-confirm-dialog-renderer>' +
        '<p>Video paused. Continue watching?</p><yt-button-renderer id="confirm-button"><button aria-label="Yes">Yes</button></yt-button-renderer>' +
        '</yt-confirm-dialog-renderer></tp-yt-paper-dialog></ytd-popup-container>');
      document.querySelector('#confirm-button button').onclick = () => { document.querySelector('ytd-popup-container').remove(); video.play(); };
    };
    // Another question that uses the same kind of dialog.
    window.askOther = () => {
      document.body.insertAdjacentHTML('beforeend',
        '<ytd-popup-container><tp-yt-paper-dialog role="dialog"><yt-confirm-dialog-renderer>' +
        '<p>Delete this playlist?</p><yt-button-renderer id="cancel-button"><button>Cancel</button></yt-button-renderer>' +
        '<yt-button-renderer id="confirm-button"><button>Delete</button></yt-button-renderer>' +
        '</yt-confirm-dialog-renderer></tp-yt-paper-dialog></ytd-popup-container>');
      document.querySelector('#confirm-button button').onclick = () => (window.deleted = true);
    };
  </script>`);

type Page = { events: string[]; idle(): number; ask(): void; askOther(): void; deleted?: boolean };
const paused = (it: Running) => it.youtube.evaluate(() => document.querySelector('video')!.paused);

async function playing(run: (it: Running) => Promise<void>, settings: unknown = {}) {
  const data = temporaryFolder('data');
  writeFileSync(join(data, 'settings.json'), JSON.stringify(settings));
  const it = await launchApp({ site: () => page, data });
  try {
    await until(async () => !(await paused(it)), 'the video to play');
    await run(it);
  } finally {
    await it.close();
  }
}

const hide = (it: Running) => it.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.hide());

appTest('a video keeps playing when the window is hidden, and the page never notices', () =>
  playing(async (it) => {
    await hide(it);
    await new Promise((done) => setTimeout(done, 500));
    assert.equal(await paused(it), false);
    assert.deepEqual(
      await it.youtube.evaluate(() => [document.hidden, document.visibilityState, (window as unknown as Page).events]),
      [false, 'visible', []],
    );
  }));

const idle = (it: Running) => it.youtube.evaluate(() => (window as unknown as Page).idle());

appTest('while a video plays, YouTube thinks somebody is there and does not ask', () =>
  playing(async (it) => {
    await until(async () => (await idle(it)) < 2000, 'the sign of life');
    // Paused by the person, nothing pretends any more.
    await it.youtube.evaluate(() => {
      document.querySelector('video')!.pause();
      Object.assign(window, { _lact: Date.now() - 3600_000 });
    });
    await new Promise((done) => setTimeout(done, 700));
    assert.ok((await idle(it)) > 3000_000);
  }));

appTest('if YouTube asks "Continue watching?" anyway, the video goes on', () =>
  playing(async (it) => {
    await it.youtube.evaluate(() => (window as unknown as Page).ask());
    await until(async () => !(await paused(it)), 'the video to go on');
    assert.equal(await it.youtube.getByText('Continue watching?').count(), 0);
  }));

appTest('never answers any other question', () =>
  playing(async (it) => {
    await it.youtube.evaluate(() => (window as unknown as Page).askOther());
    await new Promise((done) => setTimeout(done, 1200));
    assert.equal(await it.youtube.evaluate(() => (window as unknown as Page).deleted), undefined);
    assert.equal(await it.youtube.getByText('Delete this playlist?').count(), 1);
  }));

appTest('a pause by the person stays a pause', () =>
  playing(async (it) => {
    await it.youtube.evaluate(() => document.querySelector('video')!.pause());
    await hide(it);
    await new Promise((done) => setTimeout(done, 700));
    assert.equal(await paused(it), true);
  }));

appTest('switched off, YouTube decides for itself', () =>
  playing(
    async (it) => {
      assert.ok((await idle(it)) > 3000_000);
      await it.youtube.evaluate(() => (window as unknown as Page).ask());
      await new Promise((done) => setTimeout(done, 1200));
      assert.equal(await paused(it), true);
    },
    { page: { keepPlaying: false } },
  ));
