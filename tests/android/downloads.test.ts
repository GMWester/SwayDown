// Downloads: from the button under a video to the finished file among the person's videos. The programs are
// the real ones. Only where they would ask YouTube, a stand-in answers.

import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before } from 'node:test';
import { startVideoServer } from '../integration/video-server.ts';
import { swipe, tapAt } from './glass.ts';
import { displaySize, html, PACKAGE, pause, phoneTest, shell, until, type Phone } from './harness.ts';
import { adb } from './phone.ts';
import { player, playing, watch } from './player.ts';
import type { Request } from '../stand-in/internet.ts';

let server: Awaited<ReturnType<typeof startVideoServer>>;
before(async () => {
  server = await startVideoServer();
  const { port } = new URL(server.video().thumbnail!);
  await adb('reverse', `tcp:${port}`, `tcp:${port}`);
});
after(() => server.down());

const MOVIES = '/sdcard/Movies/SwayDown';
const OWN = `/data/data/${PACKAGE}/files`;

/** YouTube's row of buttons under a video, as far as SwayDown goes by it. Beside it the address of a video that is signed in for. */
const ROW = `<yt-compactify-video-action-bar-view-model style="display: flex"><button>Subscribe</button>
  <div class="ytCompactifyVideoActionBarViewModelActionButtons" style="display: flex; flex: 1; justify-content: flex-end"><button style="width: 48px; height: 48px">Like</button><button style="width: 48px; height: 48px">Share</button></div>
</yt-compactify-video-action-bar-view-model>`;
const site = (request: Request) => {
  const page = player(request);
  const { url } = request;
  if (page && typeof page.body === 'string') return { ...page, headers: { ...page.headers, 'set-cookie': 'LOGIN_INFO=the-sign-in; Domain=.youtube.com; Path=/; Secure; HttpOnly' }, body: page.body.replace('</h1>', `</h1>${ROW}`) };
  if (page) return page;
  return html(`<h1>Start</h1><p><a id="link" href="/watch?v=pressed&pp=tracker" style="display: block; height: 80px">A video</a></p><p>${url.pathname}</p>`, '<meta name="viewport" content="width=device-width">');
};

/** Puts a newer downloader into the app, which has these answers instead of YouTube's. */
async function answer(answers: Record<string, unknown> = {}): Promise<void> {
  const folder = mkdtempSync(join(tmpdir(), 'sway-downloader-'));
  copyFileSync('tests/android/stand-in-downloader.py', join(folder, '__main__.py'));
  writeFileSync(join(folder, 'answers.json'), JSON.stringify({ any: server.video(), ...answers }));
  await shell('rm -rf /data/local/tmp/downloader');
  await adb('push', folder, '/data/local/tmp/downloader');
  const to = `${OWN}/downloads/downloader/2099.1.1`;
  await shell(`mkdir -p ${to} && cp /data/local/tmp/downloader/* ${to}/ && chown -R $(stat -c %u:%g ${OWN}) ${OWN}/downloads && restorecon -R ${OWN}/downloads; rm -rf ${MOVIES}`);
}

/** What the downloader was asked, and whether it was given an account. */
const asked = async () => (await shell(`cat ${OWN}/downloads/downloader/2099.1.1/asked.txt`)).trim().split('\n').map((line) => JSON.parse(line) as { address: string; account: string | null });

/** What the media tool in the app says about a file. */
const inside = async (file: string) => {
  const said = await shell(`"$(dirname "$(pm path ${PACKAGE} | head -1 | cut -d: -f2)")"/lib/*/libffmpeg.so -hide_banner -i "${file}" 2>&1 || true`);
  return [...said.matchAll(/Stream #0:\d+(?:\((\w+)\))?: (\w+): (\w+)/g)].map(([, language, kind, codec]) => [kind!.toLowerCase(), codec, language ?? null].join(' '));
};
const saved = async () => (await shell(`cd ${MOVIES} 2>/dev/null && find . -type f | sort || true`)).split('\n').filter(Boolean);

/** Presses something in the window by its words. */
async function press(phone: Phone, words: string): Promise<void> {
  const mark = `[...document.querySelectorAll('button, label')].find((one) => one.getClientRects().length && one.textContent.trim().startsWith(${JSON.stringify(words)}))`;
  await until(() => phone.window.evaluate(`Boolean(${mark}?.scrollIntoView({ block: 'center' }) ?? ${mark}) && !${mark}.disabled && (${mark}.id ||= 'pressed-' + Math.random().toString(36).slice(2), true)`), `"${words}" in the window`, 30_000);
  await phone.window.touch(`#${await phone.window.evaluate<string>(`${mark}.id`)}`);
}
const says = (phone: Phone, words: string | RegExp, timeout = 60_000) =>
  until(() => phone.window.evaluate<string>('document.body.innerText').then((text) => (typeof words === 'string' ? text.includes(words) : words.test(text)) || Promise.reject(new Error(text))), `${words} in the window`, timeout);

/** Opens a video and presses Download below it. */
async function choose(phone: Phone, address = '/watch?v=first&loop'): Promise<void> {
  await watch(phone, address);
  await until(() => phone.video.evaluate(`Boolean(document.querySelector('sway-button')?.isConnected)`), 'the Download button');
  await phone.video.touch('sway-button');
}

phoneTest('the button under a video leads to a finished file with everything in it', async (phone) => {
  await answer();
  await choose(phone);
  await says(phone, 'Un vídeo doblado');
  await press(phone, 'English (United States)');
  await press(phone, 'English');
  const before = (await playing(phone)).played;
  await press(phone, 'Download');
  await says(phone, /1080p, Spanish and English/);
  await says(phone, /\d MB|\d KB/);
  await until(async () => (await saved()).length === 1, 'the file', 60_000);
  assert.deepEqual(await saved(), ['./Un vídeo doblado.mkv']);
  assert.deepEqual(await inside(`${MOVIES}/Un vídeo doblado.mkv`), ['video h264 null', 'audio opus spa', 'audio aac eng', 'subtitle subrip eng']);
  // The phone's gallery knows it, and nothing is left in the app.
  assert.match(await shell(`content query --uri content://media/external/video/media --projection _display_name`), /Un vídeo doblado\.mkv/);
  assert.equal((await shell(`ls ${OWN}/unfinished ${OWN}/downloads/downloads/work`)).replaceAll(/\s|\S+:/g, ''), '');
  // Nobody said anything of an account, and the video went on behind the window.
  assert.deepEqual((await asked()).map(({ account }) => account), [null]);
  assert.ok((await playing(phone)).played > before + 1);
}, { site, minutes: 3 });

phoneTest('a private video asks for the account, and only that one gets it', async (phone) => {
  await answer();
  await choose(phone, '/watch?v=private1&loop');
  await says(phone, 'This video needs an account');
  assert.deepEqual((await asked()).map(({ account }) => account), [null]);
  await press(phone, 'Use my account for this download');
  await says(phone, 'This download uses your account');
  await press(phone, 'Download');
  await until(async () => (await saved()).length === 1, 'the file', 60_000);
  const all = await asked();
  assert.ok(all.slice(1).every(({ account }) => account?.includes('the-sign-in')), JSON.stringify(all));
  assert.equal((await shell(`find ${OWN}/downloads -name 'cookies*' -o -name 'sign-in*'`)).trim(), '', 'the sign-in never stays behind');
}, { site, minutes: 3 });

phoneTest('Back, a tap beside it and a swipe down close the window, and a link pressed for long opens it', async (phone) => {
  await answer();
  const open = async () => /window for downloads open/.test(await shell(`dumpsys activity ${PACKAGE}/io.github.gmwester.swaydown.MainActivity | grep SwayDown:`));
  const [width, height] = await displaySize();
  await choose(phone);
  await says(phone, 'Un vídeo doblado');
  await phone.key('BACK');
  await until(async () => !(await open()), 'Back to close it');
  assert.ok(!(await playing(phone)).paused);

  await phone.video.touch('sway-button');
  await until(open, 'the window');
  await pause(800);
  await tapAt({ x: width / 2, y: 90 });
  await until(async () => !(await open()), 'a tap beside it to close it');

  await phone.video.touch('sway-button');
  await until(open, 'the window');
  await pause(800);
  // At its handle, a finger's width below its upper edge.
  const { top } = await phone.window.evaluate<{ top: number }>('({ top: mozInnerScreenY * devicePixelRatio })');
  await swipe({ x: width / 2, y: top - 10 }, { x: width / 2, y: height * 0.8 });
  await until(async () => !(await open()), 'a swipe down to close it');
  assert.ok(!(await playing(phone)).paused);

  // Small, so that YouTube's page is there to press something in it.
  await phone.key('BACK');
  await pause(800);
  const link = await phone.page.evaluate<{ x: number; y: number }>(`(() => { const box = document.querySelector('#link').getBoundingClientRect(); return { x: (mozInnerScreenX + box.x + 60) * devicePixelRatio, y: (mozInnerScreenY + box.y + 40) * devicePixelRatio }; })()`);
  await swipe(link, link, 900);
  await phone.tapText('Download');
  await until(open, 'the window');
  await until(async () => (await asked()).at(-1)!.address.endsWith('v=pressed'), 'that video to be looked at');
}, { site, minutes: 2 });

phoneTest('a link shared from another app opens the window, and a second file with the same name gets another one', async (phone) => {
  await answer();
  for (const video of ['shared1', 'shared2']) {
    await shell(`am start -a android.intent.action.SEND -t text/plain --es android.intent.extra.TEXT 'Look at this: https://youtu.be/${video}?si=tracker' -n ${PACKAGE}/io.github.gmwester.swaydown.MainActivity`);
    await until(async () => (await asked().catch(() => [])).some(({ address }) => address.endsWith(`v=${video}`)), 'that video to be looked at', 30_000);
    await says(phone, 'Un vídeo doblado');
    await press(phone, 'Download');
    await says(phone, /1080p, Spanish/);
    await phone.window.touch('#tab-download');
  }
  await until(async () => (await saved()).length === 2, 'both files', 60_000);
  assert.deepEqual((await saved()).map((name) => name.replace(/\(\d\)/, '(n)')).sort(), ['./Un vídeo doblado (n).mkv', './Un vídeo doblado.mkv']);
}, { site, minutes: 3 });

phoneTest('a playlist goes into a folder of its own, and what was cut off goes on', async (phone) => {
  const entries = [1, 2, 3].map((place) => ({ id: `listed${place}`, title: `Song ${place}`, duration: 6 }));
  await answer({ list: { title: 'Songs: for the road', entries } });
  await shell(`am start -a android.intent.action.SEND -t text/plain --es android.intent.extra.TEXT 'https://www.youtube.com/playlist?list=PLsongs' -n ${PACKAGE}/io.github.gmwester.swaydown.MainActivity`);
  await says(phone, 'Songs: for the road');
  server.moods.set('picture.mp4', 'slow');
  await press(phone, 'Download 3 videos');
  await says(phone, / of \d+ KB/);
  // Android ends the app without a word.
  await shell(`kill -9 $(pidof ${PACKAGE})`);
  server.moods.clear();
  await pause(1500);
  assert.deepEqual(await saved(), [], 'nothing unfinished lies among the videos');
  await phone.open();
  await until(async () => (await saved()).length === 3, 'all three files', 90_000);
  assert.deepEqual(await saved(), [1, 2, 3].map((place) => `./Songs - for the road/${place} - Un vídeo doblado.mkv`));
}, { site, minutes: 4 });
