import assert from 'node:assert/strict';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from 'playwright-core';
import { appTest, html, launchApp, root, temporaryFolder, until, type LaunchOptions, type Running } from './harness.ts';
import { DOLBY, putSavedVideos, type SavedVideo } from './saved-video.ts';

const NO_INTERNET = ['--host-resolver-rules=MAP * ~NOTFOUND'];
const FILM: SavedVideo = { id: 'dubbedVideo', title: 'Un vídeo doblado' };

async function withSaved(saved: SavedVideo[], run: (it: Running, files: string[]) => Promise<void>, options: LaunchOptions = {}) {
  const data = options.data ?? temporaryFolder('data');
  const videos = temporaryFolder('saved');
  const files = putSavedVideos(data, videos, saved);
  const it = await launchApp({ settings: { downloads: { folder: videos } }, data, ...options });
  try {
    await run(it, files);
  } finally {
    await it.close();
  }
}

interface Playing {
  time: number;
  paused: boolean;
  sounds: boolean[];
  words: string;
  title: string;
}
const playing = (page: Page) =>
  page.evaluate((): Playing | null => {
    const video = document.querySelector('video') as (HTMLVideoElement & { audioTracks: Iterable<{ enabled: boolean }> }) | null;
    if (!video) return null;
    const showing = [...video.textTracks].filter(({ mode }) => mode === 'showing');
    return {
      time: video.currentTime,
      paused: video.paused,
      sounds: Array.from(video.audioTracks, ({ enabled }) => enabled),
      words: showing.flatMap(({ activeCues }) => [...(activeCues ?? [])].map((cue) => (cue as VTTCue).text)).join(),
      title: document.querySelector('main h1')?.textContent ?? '',
    };
  });
const plays = (it: Running, what = 'it to play', from = 0.2) => until(async () => { const now = await playing(it.bar); return now && !now.paused && now.time > from && now; }, what);
const youtubeShows = (it: Running) => it.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.contentView.children[0]!.getVisible());
const watch = async (it: Running, title = FILM.title) => (await it.panel('Downloads')).getByRole('button', { name: `Watch ${title}` }).click();
const seek = (it: Running, seconds: number) => it.bar.getByRole('slider', { name: 'Position' }).fill(String(seconds));

appTest('a saved video plays in the window, with the sounds and subtitles that were saved', () =>
  withSaved([FILM], async (it) => {
    await watch(it);
    const now = await plays(it);
    assert.equal(now.title, FILM.title);
    assert.equal(await youtubeShows(it), false);
    assert.deepEqual(now.sounds, [true, false]);

    const sound = it.bar.getByRole('combobox', { name: 'Sound' });
    assert.deepEqual(await sound.locator('option').allTextContents(), ['Spanish (Latin America) (original)', 'English (United States)']);
    await sound.selectOption({ label: 'English (United States)' });
    await until(async () => JSON.stringify((await playing(it.bar))?.sounds) === '[false,true]', 'the English sound');

    const subtitles = it.bar.getByRole('combobox', { name: 'Subtitles' });
    assert.deepEqual(await subtitles.locator('option').allTextContents(), ['Off', 'English']);
    await subtitles.selectOption({ label: 'English' });
    await seek(it, 1);
    await until(async () => (await playing(it.bar))?.words, 'words on the picture');
    await subtitles.selectOption({ label: 'Off' });
    await until(async () => (await playing(it.bar))?.words === '', 'them to go');

    await it.bar.keyboard.press('Space');
    await until(async () => (await playing(it.bar))?.paused, 'the space bar to pause it');
    await seek(it, 4);
    await until(async () => Math.abs((await playing(it.bar))!.time - 4) < 0.2, 'it to jump');
    await it.bar.getByRole('button', { name: 'Back to YouTube' }).click();
    await until(() => youtubeShows(it), 'YouTube to be back');
    await until(async () => (await playing(it.bar)) === null, 'the player to go');
  }));

appTest('remembers where a video was left, also after closing', async () => {
  const data = temporaryFolder('data');
  await withSaved([FILM], async (it) => {
    await watch(it);
    await plays(it);
    await it.bar.keyboard.press('Space');
    await until(async () => (await playing(it.bar))?.paused, 'the space bar to work right away');
    await seek(it, 3);
    await until(async () => Math.abs((await playing(it.bar))!.time - 3) < 0.2, 'it to jump');
    await it.bar.getByRole('button', { name: 'Back to YouTube' }).click();
    await until(() => (JSON.parse(readFileSync(join(data, 'downloads', 'downloads.json'), 'utf8')) as { position: number }[])[0]!.position > 2.5, 'the place to be saved');
  }, { data });
  const it = await launchApp({ data });
  try {
    await watch(it);
    assert.ok((await plays(it)).time >= 2.9, 'it goes on where it was');
  } finally {
    await it.close();
  }
});

appTest('without internet the window shows what was saved, pictures and all, and plays it', () =>
  withSaved([FILM, { id: 'jNQXAC9IVRw', title: 'Me at the zoo' }], async (it) => {
    await it.bar.getByRole('heading', { name: "You're offline" }).waitFor();
    const card = it.bar.getByRole('button', { name: 'Watch Me at the zoo' });
    await card.waitFor();
    await until(() => card.locator('img').evaluate((image) => (image as HTMLImageElement).naturalWidth > 0), 'its picture');
    await card.click();
    assert.equal((await plays(it)).title, 'Me at the zoo');
    await it.bar.getByRole('button', { name: 'Back to your videos' }).click();
    await it.bar.getByRole('heading', { name: "You're offline" }).waitFor();
  }, { flags: NO_INTERNET }));

appTest('offers YouTube again when the internet is back', () =>
  withSaved([FILM], async (it) => {
    await it.app.context().setOffline(true);
    await it.bar.getByRole('button', { name: 'Reload' }).click();
    await it.bar.getByRole('heading', { name: "You're offline" }).waitFor();
    await it.app.context().setOffline(false);
    await it.bar.getByRole('button', { name: 'Go to YouTube' }).click();
    await until(() => youtubeShows(it), 'YouTube to be back');
    await until(() => it.youtube.url() === 'https://www.youtube.com/', 'its page');
  }));

appTest('keeps trying for a moment when the connection is not quite back', () => {
  let answers = false;
  return withSaved([FILM], async (it) => {
    await it.app.context().setOffline(true);
    await it.bar.getByRole('button', { name: 'Reload' }).click();
    const again = it.bar.getByRole('button', { name: 'Try again' });
    await again.click();
    await it.bar.getByRole('button', { name: 'Connecting' }).waitFor();
    answers = true;
    await it.app.context().setOffline(false);
    await until(() => youtubeShows(it), 'YouTube to be back without another click');
    assert.equal(answers, true);
  });
});

appTest('YouTube goes quiet when a saved video starts', () =>
  withSaved([FILM], async (it) => {
    await it.youtube.evaluate(async () => {
      const video = document.createElement('video');
      video.src = '/clip.mp4';
      video.muted = true;
      video.loop = true;
      document.body.append(video);
      await video.play();
    });
    await watch(it);
    await plays(it);
    await until(() => it.youtube.evaluate(() => document.querySelector('video')!.paused), 'YouTube to pause');
  }, { site: ({ url }) => (url.pathname === '/clip.mp4' ? { headers: { 'content-type': 'video/mp4' }, body: readFileSync(join(root, 'tests/fixtures/media/combined.mp4')) } : html('<h1>YouTube</h1>')) }));

appTest('a file that was deleted says so, and can be taken off the list', () =>
  withSaved([FILM], async (it, [file]) => {
    rmSync(file!);
    const panel = await it.panel('Downloads');
    await panel.getByText('moved or deleted').waitFor();
    assert.equal(await panel.getByRole('button', { name: `Watch ${FILM.title}` }).count(), 0);
    await panel.getByRole('button', { name: `Take ${FILM.title} off the list` }).click();
    await panel.getByText('No downloads yet').waitFor();
  }));

appTest('Dolby sound is handed to the person\'s own player instead of playing without a word', () =>
  withSaved([{ ...FILM, sounds: [DOLBY] }], async (it, [file]) => {
    await it.app.evaluate(({ shell }) => {
      Object.assign(globalThis, { shown: [] });
      shell.openPath = async (path) => ((globalThis as unknown as { shown: string[] }).shown.push(path), '');
    });
    await watch(it);
    await it.bar.getByText(/Dolby/).waitFor();
    await it.bar.getByRole('button', { name: 'Open in your own player' }).click();
    assert.deepEqual(await it.app.evaluate(() => (globalThis as unknown as { shown: string[] }).shown), [file]);
  }));

appTest('a saved playlist goes on by itself, in its own order', () =>
  withSaved([
    { id: 'c', title: 'Something else' },
    { id: 'b', title: 'Second song', playlist: 'Road songs', place: 2 },
    { id: 'a', title: 'First song', playlist: 'Road songs', place: 1 },
  ], async (it) => {
    await watch(it, 'First song');
    await plays(it);
    assert.equal(await it.bar.getByRole('button', { name: 'Previous' }).isEnabled(), false);
    await seek(it, 5.6);
    await until(async () => (await playing(it.bar))?.title === 'Second song', 'the next one');
    await plays(it, 'it to play');
    assert.equal(await it.bar.getByRole('button', { name: 'Next' }).isEnabled(), false, 'the last one has nothing after it');
    await it.bar.getByRole('button', { name: 'Previous' }).click();
    await until(async () => (await playing(it.bar))?.title === 'First song', 'the one before');
  }));

appTest('no page from the internet can read the saved videos', () =>
  withSaved([FILM], async (it) => {
    const address = `sway://ui/media/${FILM.id}/video`;
    const own = (one: string) => it.app.evaluate(({ net }, wanted) => net.fetch(wanted).then(({ status }) => status), one);
    assert.equal(await own(address), 200);
    const theirs = await it.youtube.evaluate(async (one) => {
      const video = document.createElement('video');
      const shown = new Promise((done) => ((video.onloadedmetadata = () => done('shown')), (video.onerror = () => done('refused'))));
      video.src = one;
      return [await fetch(one).then(({ status }) => status, () => 'refused'), await shown];
    }, address);
    assert.deepEqual(theirs, ['refused', 'refused']);
    for (const wrong of ['sway://ui/media/nobody/video', `sway://ui/media/${FILM.id}/../../downloads.json`, `sway://ui/media/${FILM.id}/subtitle/9`]) {
      assert.equal(await own(wrong), 404, wrong);
    }
  }));
