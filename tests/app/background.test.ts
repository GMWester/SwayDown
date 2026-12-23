import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { appTest, html, launchApp, root, temporaryFolder, until, type LaunchOptions, type Running } from './harness.ts';
import { putSavedVideos } from './saved-video.ts';

const CLIP = { headers: { 'content-type': 'video/mp4' }, body: readFileSync(join(root, 'tests/fixtures/media/combined.mp4')) };
const WATCH = html(
  `<div id="movie_player"><video src="/clip.mp4" loop></video><a class="ytp-next-button" href="#" onclick="window.next = (window.next ?? 0) + 1; return false">next</a></div>`,
  "<script>document.title = '(2) Big Buck Bunny - YouTube'</script>",
);

async function running(run: (it: Running) => Promise<void>, options: LaunchOptions = {}) {
  const it = await launchApp({ site: ({ url }) => (url.pathname === '/clip.mp4' ? CLIP : WATCH), settings: {}, ...options });
  // The tray belongs to the system, out of reach of a test. What it is told is not.
  await it.app.evaluate(({ dialog, Notification, Tray }) => {
    const seen = { menu: null as Electron.Menu | null, asked: [] as string[], answer: 0, told: [] as string[] };
    Object.assign(globalThis, { seen });
    Tray.prototype.setContextMenu = (menu) => void (seen.menu = menu);
    Notification.prototype.show = function () {
      seen.told.push(this.body);
    };
    dialog.showMessageBox = (async (_window: unknown, { message }: { message: string }) => (seen.asked.push(message), { response: seen.answer, checkboxChecked: false })) as never;
  });
  try {
    await run(it);
  } finally {
    await it.close();
  }
}

interface Seen {
  menu: Electron.Menu | null;
  asked: string[];
  answer: number;
  told: string[];
}
const play = (it: Running, muted = false) =>
  it.youtube.evaluate(async (quiet) => {
    const video = document.querySelector('video')!;
    video.muted = quiet;
    await video.play();
  }, muted);
const close = (it: Running) => it.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.close());
const visible = (it: Running) => it.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.isVisible() ?? false);
const gone = (it: Running) => Promise.race([it.app.waitForEvent('close').then(() => true), new Promise((done) => setTimeout(() => done(false), 7000))]);
const tray = (it: Running) =>
  it.app.evaluate(() => (globalThis as unknown as { seen: Seen }).seen.menu?.items.filter(({ type }) => type !== 'separator').map(({ label, enabled }) => (enabled ? label : `(${label})`)) ?? null);
const press = (it: Running, label: string) =>
  it.app.evaluate((_, wanted) => (globalThis as unknown as { seen: Seen }).seen.menu!.items.find((one) => one.label === wanted)!.click(), label);
const seen = <Part extends 'asked' | 'told'>(it: Running, part: Part) => it.app.evaluate((_, one) => (globalThis as unknown as { seen: Seen }).seen[one], part);

appTest('closing the window while something plays lets it play on, with an icon to control it', () =>
  running(async (it) => {
    await play(it);
    await until(async () => (await it.youtube.evaluate(() => document.querySelector('video')!.currentTime)) > 0.3, 'it to play');
    await close(it);
    await until(async () => !(await visible(it)), 'the window to go');
    const time = () => it.youtube.evaluate(() => document.querySelector('video')!.currentTime);
    const before = await time();
    await until(async () => (await time()) !== before, 'it to play on');
    assert.equal(await it.youtube.evaluate(() => document.querySelector('video')!.paused), false);
    assert.deepEqual(await until(() => tray(it), 'the icon'), ['(Big Buck Bunny)', 'Open SwayDown', 'Pause', 'Next', 'Quit SwayDown']);
    assert.equal((await seen(it, 'told')).length, 1, 'the first time it says where it went');

    await press(it, 'Pause');
    await until(() => it.youtube.evaluate(() => document.querySelector('video')!.paused), 'it to pause');
    await until(async () => (await tray(it))?.includes('Play'), 'the menu to follow');
    await press(it, 'Next');
    await until(() => it.youtube.evaluate(() => (window as unknown as { next?: number }).next === 1), 'the next one');
    await press(it, 'Open SwayDown');
    await until(() => visible(it), 'the window to be back');

    await play(it);
    await close(it);
    await until(async () => !(await visible(it)), 'the window to go again');
    assert.equal((await seen(it, 'told')).length, 1, 'once is enough');
    await press(it, 'Quit SwayDown');
    assert.equal(await gone(it), true);
  }));

appTest('closing with nothing playing quits, and a silent preview counts as nothing', () =>
  running(async (it) => {
    await play(it, true);
    await close(it);
    assert.equal(await gone(it), true);
  }));

appTest('with that switched off, closing quits even while something plays', () =>
  running(async (it) => {
    await play(it);
    await close(it);
    assert.equal(await gone(it), true);
  }, { settings: { background: { keepPlayingWhenClosed: false } } }));

appTest('closing with a download running asks first', () =>
  running(async (it) => {
    await it.youtube.goto('https://www.youtube.com/watch?v=aqz-KE-bpKQ');
    const panel = await it.panel('This video');
    await panel.getByRole('button', { name: /^Download \d/ }).click();
    await panel.getByRole('progressbar').waitFor();
    await it.app.evaluate(() => void ((globalThis as unknown as { seen: Seen }).seen.answer = 2));
    await close(it);
    await until(async () => (await seen(it, 'asked')).length === 1, 'the question');
    assert.equal(await visible(it), true, 'never mind means never mind');
    await it.app.evaluate(() => void ((globalThis as unknown as { seen: Seen }).seen.answer = 0));
    await close(it);
    await until(async () => !(await visible(it)), 'the window to go while the download stays');
    await it.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.show());
    await it.app.evaluate(() => void ((globalThis as unknown as { seen: Seen }).seen.answer = 1));
    await close(it);
    assert.equal(await gone(it), true);
  }, { env: { FAKE_PACE: '900' } }));

appTest('a saved video plays on as well', async () => {
  const data = temporaryFolder('data');
  const videos = temporaryFolder('saved');
  putSavedVideos(data, videos, [
    { id: 'a', title: 'First song', playlist: 'Road songs', place: 1 },
    { id: 'b', title: 'Second song', playlist: 'Road songs', place: 2 },
  ]);
  await running(async (it) => {
    await (await it.panel('Downloads')).getByRole('button', { name: 'Watch First song' }).click();
    const playing = () => it.bar.evaluate(() => { const video = document.querySelector('video'); return video && !video.paused && video.currentTime > 0.1; });
    await until(playing, 'it to play');
    await close(it);
    await until(async () => !(await visible(it)), 'the window to go');
    assert.deepEqual(await until(() => tray(it), 'the icon'), ['(First song)', 'Open SwayDown', 'Pause', 'Next', 'Quit SwayDown']);
    await press(it, 'Next');
    await until(async () => (await tray(it))?.[0] === '(Second song)', 'the next one');
    await until(playing, 'it to play');
    await press(it, 'Pause');
    await until(() => it.bar.evaluate(() => document.querySelector('video')!.paused), 'it to pause');
  }, { data, settings: { downloads: { folder: videos } } });
});

appTest('the keys people expect work, on every page', () =>
  running(async (it) => {
    await it.youtube.goto('https://www.youtube.com/watch?v=aqz-KE-bpKQ');
    const item = (label: string) =>
      it.app.evaluate(({ Menu }, wanted) => {
        const all = (menu: Electron.Menu | null): Electron.MenuItem[] => (menu?.items ?? []).flatMap((one) => [one, ...all(one.submenu ?? null)]);
        const found = all(Menu.getApplicationMenu()).find((one) => one.label === wanted);
        found?.click();
        return found?.accelerator;
      }, label);
    const zoom = () => it.app.evaluate(({ BrowserWindow }) => (BrowserWindow.getAllWindows()[0]!.contentView.children[0] as Electron.WebContentsView).webContents.getZoomFactor());
    assert.equal(await item('Bigger'), 'CmdOrCtrl+Plus');
    await until(async () => (await zoom()) > 1, 'the page to be bigger');
    assert.equal(await item('Normal size'), 'CmdOrCtrl+0');
    await until(async () => (await zoom()) === 1, 'the page to be as before');
    assert.equal(await item('Download this video'), 'CmdOrCtrl+D');
    const panel = await until(() => it.app.windows().find((one) => one.url().startsWith('sway://ui/panel.html')), 'the panel');
    await panel.getByRole('heading', { name: /Big Buck Bunny/ }).waitFor();
  }));

appTest('a video can leave the window and float on top of everything', () =>
  running(async (it) => {
    await it.youtube.goto('https://www.youtube.com/watch?v=aqz-KE-bpKQ');
    await play(it);
    await it.bar.getByRole('button', { name: 'Pop the video out' }).click();
    await until(() => it.youtube.evaluate(() => document.pictureInPictureElement !== null), 'it to float');
    await it.bar.getByRole('button', { name: 'Pop the video out' }).click();
    await until(() => it.youtube.evaluate(() => document.pictureInPictureElement === null), 'it to come back');
  }));
