// Downloads: from the button under a video to the finished file among the person's videos. The programs are
// the real ones. Only where they would ask YouTube, a stand-in answers.

import assert from 'node:assert/strict';
import { answer, asked, choose, inside, MOVIES, OWN, press, saved, says, server, site } from './downloading.ts';
import { swipe, tapAt } from './glass.ts';
import { API, displaySize, PACKAGE, pause, phoneTest, shell, until } from './harness.ts';
import { playing } from './player.ts';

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

phoneTest('another folder can be picked, for all downloads from then on, and says so when it is gone', async (phone) => {
  await answer();
  await shell(`rm -rf /sdcard/Movies/Elsewhere; mkdir -p /sdcard/Movies/Elsewhere`);
  await choose(phone);
  await says(phone, 'Un vídeo doblado');
  await press(phone, 'Change folder');
  await phone.tapText('Elsewhere', 30_000);
  await phone.tapText('Use this folder'.toUpperCase(), 10_000).catch(() => phone.tapText('Use this folder'));
  await phone.tapText('ALLOW', 10_000).catch(() => phone.tapText('Allow'));
  await says(phone, 'Movies/Elsewhere');
  await press(phone, 'Download');
  const there = async () => (await shell('ls /sdcard/Movies/Elsewhere || true')).trim();
  await until(async () => (await there()) === 'Un vídeo doblado.mkv', 'the file in the other folder', 60_000);
  assert.deepEqual(await saved(), []);
  assert.equal((await inside('/sdcard/Movies/Elsewhere/Un vídeo doblado.mkv'))[0], 'video h264 null');

  await shell('rm -rf /sdcard/Movies/Elsewhere');
  await phone.window.touch('#tab-download');
  await press(phone, 'Download');
  await says(phone, "SwayDown isn't allowed to save in that folder. Choose another one.");
}, { site, minutes: 4, unless: API < 29 && 'an older window for picking folders' });
