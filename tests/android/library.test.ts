// Watching what was saved: in the app's own player, on the layer where YouTube's videos are, and without
// internet in YouTube's place.

import assert from 'node:assert/strict';
import { answer, choose, MOVIES, press, saved, says, server, site, songs } from './downloading.ts';
import { swipe, tapAt } from './glass.ts';
import { API, displaySize, FLOATS, NO_TURNING, PACKAGE, pause, phoneTest, shell, until, type Phone } from './harness.ts';
import { press as pressOutside } from './player.ts';

/** What the app says of its player and its layer. */
const told = () => shell(`dumpsys activity ${PACKAGE}/io.github.gmwester.swaydown.MainActivity | grep SwayDown`);
async function doing() {
  const text = await told();
  const [, at] = / at ([\d.]+) of /.exec(text) ?? [];
  const [, shown, fills] = /SwayDown: video (\w+), fills (\w+)/.exec(text)!;
  const [, tracks = ''] = /playing, \[(.*?)\]/.exec(text) ?? [];
  return { at: Number(at), playing: / s, playing,/.test(text), shown, full: fills === 'true', tracks, text };
}
const plays = () => until(async () => ((await doing()).playing ? true : Promise.reject(new Error((await doing()).text))), 'the saved video to play', 20_000);

/** Saves a video and makes it twenty times as long, so that there is time to do something with it. */
async function save(phone: Phone): Promise<void> {
  await answer({ any: { ...server.video(), duration: 120 } });
  await choose(phone);
  await says(phone, 'Un vídeo doblado');
  await press(phone, 'English (United States)');
  await press(phone, 'English');
  await press(phone, 'Download');
  await until(async () => (await saved()).length === 1, 'the file', 60_000);
  await says(phone, /1080p, Spanish and English[^\n]*, \d/);
  await phone.keep('saved-in-the-list');
  const file = `${MOVIES}/Un vídeo doblado.mkv`;
  await shell(`"$(dirname "$(pm path ${PACKAGE} | head -1 | cut -d: -f2)")"/lib/*/libffmpeg.so -loglevel error -y -stream_loop 19 -i "${file}" -map 0 -c copy /data/local/tmp/long.mkv < /dev/null && cat /data/local/tmp/long.mkv > "${file}"`);
}

phoneTest('a saved video plays in the app with the same movements, in every language, and goes on where it was', async (phone) => {
  await save(phone);
  // From the list of downloads.
  await phone.window.touch('.item button.shot');
  await plays();
  const [width, height] = await displaySize();
  assert.equal((await doing()).shown, 'LARGE');
  assert.match((await doing()).tracks, /video.*audio (spa|es)/);
  await phone.keep('saved-large');

  // Small and large again, as YouTube's.
  await swipe({ x: width * 0.3, y: height * 0.15 }, { x: width * 0.3, y: height * 0.95 });
  await until(async () => (await doing()).shown === 'SMALL', 'the small player');
  assert.ok((await doing()).playing);
  await phone.keep('saved-small');
  await phone.tapText('Un vídeo doblado');
  await until(async () => (await doing()).shown === 'LARGE', 'the large player');
  await pause(600);

  // Up for full screen, Back out of it.
  if (!NO_TURNING) {
    await swipe({ x: width * 0.3, y: height * 0.2 }, { x: width * 0.3, y: height * 0.06 }, 120);
    await until(async () => (await doing()).full, 'full screen');
    await pause(1500);
    await phone.keep('saved-full');
    await phone.key('BACK');
    await until(async () => !(await doing()).full, 'the page again');
    await pause(1500);
  }

  // Another language, in the player's own menu.
  const dots = Number(/\d+/.exec(await shell('wm density'))![0]) / 160;
  const menu = async () => {
    await tapAt({ x: width * 0.5, y: height * 0.15 });
    if (API >= 28) await phone.tapText('Settings', 5000);
    else {
      // The oldest version's tool for reading the display crashes on these buttons. They always have the same places.
      const [, right, bottom] = /large Box\(.*?right=([\d.]+), bottom=([\d.]+)/.exec((await doing()).text)!.map(Number);
      await tapAt({ x: right! - 78 * dots, y: bottom! - 30 * dots });
    }
    await phone.tapText('Audio', 5000);
  };
  // The buttons go away by themselves after five seconds, which is little on a busy phone.
  await menu().catch(menu).catch(menu).catch(menu);
  await until(async () => (await phone.screen()).split('\n').find((line) => /English/.test(line)), 'English in the menu').then((line) => phone.tapText(line));
  await until(async () => /audio en/.test((await doing()).tracks), 'the other language');

  // With the phone locked, and with the button on the headphones.
  await phone.key('SLEEP');
  const before = (await doing()).at;
  await pause(4000);
  assert.ok((await doing()).at > before + 2, `${before} -> ${(await doing()).text}`);
  await pressOutside(phone, 'Pause');
  await until(async () => !(await doing()).playing, 'it to stop');
  await phone.key('WAKEUP');
  await shell('wm dismiss-keyguard');
  await phone.open();
  const { at } = await doing();
  assert.ok(at > 5);

  // Ended by Android and opened again, it is in the list and goes on where it was.
  await phone.key('BACK');
  await pause(1000);
  await phone.restart();
  await shell(`am start -a io.github.gmwester.swaydown.DOWNLOADS -n ${PACKAGE}/io.github.gmwester.swaydown.MainActivity`);
  await says(phone, 'Un vídeo doblado', 30_000);
  await phone.window.touch('.item button.shot');
  await plays();
  assert.ok((await doing()).at >= at - 1, `${at} -> ${(await doing()).text}`);
}, { site, minutes: 4 });

phoneTest('at its end a video goes on with the next one of its playlist, as small as it was', async (phone) => {
  await songs(phone, 2);
  await press(phone, 'Download 2 videos');
  await until(async () => (await saved()).length === 2, 'both files', 60_000);
  await until(() => phone.window.evaluate(`Boolean(document.querySelector('[aria-label="Watch Song 1"]'))`), 'the first one in the list');
  await phone.window.touch('[aria-label="Watch Song 1"]');
  await plays();
  const [width, height] = await displaySize();
  await swipe({ x: width * 0.3, y: height * 0.15 }, { x: width * 0.3, y: height * 0.95 });
  await until(async () => (await doing()).shown === 'SMALL', 'the small player');
  await until(async () => /Song 2/.test(await phone.screen()), 'the second one', 20_000);
  await plays();
  assert.equal((await doing()).shown, 'SMALL');
}, { site, minutes: 3 });

phoneTest('without internet the saved videos are in the place of YouTube', async (phone) => {
  await save(phone);
  await phone.key('BACK');
  phone.internet.stop();
  await shell(`am force-stop ${PACKAGE}`);
  await phone.open();
  await until(async () => /YouTube can't be reached/.test(await phone.screen()), 'the message', 60_000);
  await until(async () => /What you saved plays without it[\s\S]*Un vídeo doblado/.test(await phone.screen()), 'the list', 30_000);
  await phone.keep('saved-offline');
  await phone.tapText('Un vídeo doblado');
  await plays();
  if (FLOATS) {
    await phone.key('HOME');
    await until(async () => /floats above other apps/.test(await shell(`cat /data/data/${PACKAGE}/files/diary.txt`)), 'the floating window');
    await pause(1500);
    assert.ok((await doing()).playing);
    await phone.open();
  }
  await until(async () => (await doing()).shown === 'LARGE', 'the large player');

  // Somebody deletes the file with another app.
  await phone.key('BACK');
  await shell(`content delete --uri content://media/external/video/media --where "_display_name='Un vídeo doblado.mkv'"; rm -f ${MOVIES}/*`);
  await shell(`am start -a io.github.gmwester.swaydown.DOWNLOADS -n ${PACKAGE}/io.github.gmwester.swaydown.MainActivity`);
  await phone.find();
  await says(phone, 'The file was moved or deleted', 30_000);
}, { site, minutes: 4 });
