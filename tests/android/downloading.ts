// What the tests of downloads and of saved videos share. The programs in the app are the real ones. Only where
// they would ask YouTube, a stand-in answers.

import { copyFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before } from 'node:test';
import { startVideoServer } from '../integration/video-server.ts';
import { API, html, PACKAGE, shell, until, type Phone } from './harness.ts';
import { adb } from './phone.ts';
import { player, watch } from './player.ts';
import type { Request } from '../stand-in/internet.ts';

export let server: Awaited<ReturnType<typeof startVideoServer>>;
before(async () => {
  server = await startVideoServer();
  const { port } = new URL(server.video().thumbnail!);
  await adb('reverse', `tcp:${port}`, `tcp:${port}`);
});
after(() => server.down());

export const MOVIES = '/sdcard/Movies/SwayDown';
export const OWN = `/data/data/${PACKAGE}/files`;

/** YouTube's row of buttons under a video, as far as SwayDown goes by it. Beside it the address of a video that is signed in for. */
const ROW = `<yt-compactify-video-action-bar-view-model style="display: flex"><button>Subscribe</button>
  <div class="ytCompactifyVideoActionBarViewModelActionButtons" style="display: flex; flex: 1; justify-content: flex-end"><button style="width: 48px; height: 48px">Like</button><button style="width: 48px; height: 48px">Share</button></div>
</yt-compactify-video-action-bar-view-model>`;
export const site = (request: Request) => {
  const page = player(request);
  const { url } = request;
  if (page && typeof page.body === 'string') return { ...page, headers: { ...page.headers, 'set-cookie': 'LOGIN_INFO=the-sign-in; Domain=.youtube.com; Path=/; Secure; HttpOnly' }, body: page.body.replace('</h1>', `</h1>${ROW}`) };
  if (page) return page;
  return html(`<h1>Start</h1><p><a id="link" href="/watch?v=pressed&pp=tracker" style="display: block; height: 80px">A video</a></p><p>${url.pathname}</p>`, '<meta name="viewport" content="width=device-width">');
};

/**
 * Puts a newer downloader into the app, which has these answers instead of YouTube's. What Android asks a person
 * during the first download is settled as well, unless a test wants to be asked.
 */
export async function answer(answers: Record<string, unknown> = {}, { asks = false } = {}): Promise<void> {
  const folder = mkdtempSync(join(tmpdir(), 'sway-downloader-'));
  copyFileSync('tests/android/stand-in-downloader.py', join(folder, '__main__.py'));
  writeFileSync(join(folder, 'answers.json'), JSON.stringify({ any: server.video(), ...answers }));
  await shell('rm -rf /data/local/tmp/downloader');
  await adb('push', folder, '/data/local/tmp/downloader');
  const to = `${OWN}/downloads/downloader/2099.1.1`;
  await shell(`mkdir -p ${to} && cp /data/local/tmp/downloader/* ${to}/ && chown -R $(stat -c %u:%g ${OWN}) ${OWN}/downloads && restorecon -R ${OWN}/downloads; content delete --uri content://media/external/video/media --where "_data LIKE '%/SwayDown/%'"; rm -rf ${MOVIES}`);
  // Before Android 10, who may not read the person's files may not write there either. A person allows both at once.
  const rights = API >= 33 ? ['POST_NOTIFICATIONS'] : API < 29 ? ['READ_EXTERNAL_STORAGE', 'WRITE_EXTERNAL_STORAGE'] : [];
  if (!asks) for (const right of rights) await shell(`pm grant ${PACKAGE} android.permission.${right}`);
}

/** Whether the downloads are being kept going. */
export const service = async () => /ServiceRecord.*DownloadService/.test(await shell(`dumpsys activity services ${PACKAGE}`));

/** Shares a link to the app, as from another one. */
export const share = (link: string) =>
  shell(`am start -a android.intent.action.SEND -t text/plain --es android.intent.extra.TEXT '${link}' -n ${PACKAGE}/io.github.gmwester.swaydown.MainActivity`);

/** Waits until the app's notifications say something. */
export const noted = (words: RegExp, timeout = 30_000) =>
  until(async () => {
    const now = await notes();
    return words.test(now) || Promise.reject(new Error(now));
  }, `${words} in the notifications`, timeout);

/** What the app's notifications say. */
export async function notes(): Promise<string> {
  const lines = (await shell(`dumpsys notification --noredact | grep -E 'NotificationRecord\\(|android\\.(title|text)=' || true`)).split('\n');
  let ours = false;
  return lines.filter((line) => {
    if (!line.includes('NotificationRecord(')) return ours;
    ours = line.includes(`pkg=${PACKAGE} `);
    return false;
  }).map((line) => line.trim()).join('\n');
}

/** What the downloader was asked, and whether it was given an account. */
export const asked = async () => (await shell(`cat ${OWN}/downloads/downloader/2099.1.1/asked.txt`)).trim().split('\n').map((line) => JSON.parse(line) as { address: string; account: string | null });

/** What the media tool in the app says about a file. */
export const inside = async (file: string) => {
  const said = await shell(`"$(dirname "$(pm path ${PACKAGE} | head -1 | cut -d: -f2)")"/lib/*/libffmpeg.so -hide_banner -i "${file}" 2>&1 || true`);
  return [...said.matchAll(/Stream #0:\d+(?:\((\w+)\))?: (\w+): (\w+)/g)].map(([, language, kind, codec]) => [kind!.toLowerCase(), codec, language].filter(Boolean).join(' '));
};
export const saved = async () => (await shell(`cd ${MOVIES} 2>/dev/null && find . -type f | sort || true`)).split('\n').filter(Boolean);

/** Presses something in the window by its words, whatever size stands beside them. */
export async function press(phone: Phone, words: string): Promise<void> {
  const mark = `[...document.querySelectorAll('button:not([role=tab]), label')].find((one) => one.getClientRects().length && one.textContent.trim().replace(/\\s*[\\d.]+ [KMGT]B$/, '') === ${JSON.stringify(words)})`;
  /** Whether it is ticked. Null for everything that has no tick, or is not to lose it. */
  const ticked = () => phone.window.evaluate<boolean | null>(`(() => { const tick = ${mark}?.querySelector('input'); return !tick || (tick.type === 'radio' && tick.checked) ? null : tick.checked; })()`);
  for (let tries = 1; ; tries += 1) {
    await until(() => phone.window.evaluate(`Boolean(${mark}?.scrollIntoView({ block: 'center' }) ?? ${mark}) && !${mark}.disabled && (${mark}.id ||= 'pressed-' + Math.random().toString(36).slice(2), true)`), `"${words}" in the window`, 30_000);
    try {
      const before = await ticked();
      await phone.window.touch(`#${await phone.window.evaluate<string>(`${mark}.id`)}`);
      // A tap goes astray while something is still moving. Whoever sees that taps again.
      if (before === null || (await until(async () => (await ticked()) !== before, 'the tick', 2500).catch(() => false))) return;
      if (tries === 3) throw new Error(`"${words}" does not take a tap`);
    } catch (problem) {
      // News has come in between, and the window was drawn anew.
      if (tries === 3 || !/null|undefined/.test((problem as Error).message)) throw problem;
    }
  }
}
export const says = (phone: Phone, words: string | RegExp, timeout = 60_000) =>
  until(() => phone.window.evaluate<string>('document.body.innerText').then((text) => (typeof words === 'string' ? text.includes(words) : words.test(text)) || Promise.reject(new Error(text))), `${words} in the window`, timeout);

/** Opens a video and presses Download below it. */
export async function choose(phone: Phone, address = '/watch?v=first&loop'): Promise<void> {
  await watch(phone, address);
  await until(() => phone.video.evaluate(`Boolean(document.querySelector('sway-button')?.isConnected)`), 'the Download button');
  await phone.video.touch('sway-button');
}

/** Opens a playlist with this many videos in the window. */
export async function songs(phone: Phone, many: number): Promise<void> {
  const entries = Array.from({ length: many }, (_, place) => ({ id: `listed${place + 1}`, title: `Song ${place + 1}`, duration: 6 }));
  const videos = Object.fromEntries(entries.map(({ id, title }) => [id, { ...server.video(), title }]));
  await answer({ list: { title: 'Songs: for the road', entries }, ...videos });
  await share('https://www.youtube.com/playlist?list=PLsongs');
  await says(phone, 'Songs: for the road');
}

/** Opens the settings in SwayDown's window. */
export async function settings(phone: Phone): Promise<void> {
  await shell(`am start -a io.github.gmwester.swaydown.DOWNLOADS -n ${PACKAGE}/io.github.gmwester.swaydown.MainActivity`);
  await says(phone, 'No downloads yet');
  await phone.window.touch('#tab-settings');
}
