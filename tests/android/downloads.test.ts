// Downloads: from the button under a video to the finished file among the person's videos. The programs are
// the real ones. Only where they would ask YouTube, a stand-in answers.

import assert from 'node:assert/strict';
import { answer, asked, choose, inside, MOVIES, noted, OWN, press, saved, says, server, share, site, songs } from './downloading.ts';
import { swipe, tapAt } from './glass.ts';
import { API, displaySize, PACKAGE, pause, phoneTest, shell, until } from './harness.ts';
import { playing } from './player.ts';

phoneTest('the button under a video leads to a finished file with everything in it', async (phone) => {
  await answer({}, { asks: true });
  await choose(phone);
  await says(phone, 'Un vídeo doblado');
  await press(phone, 'English (United States)');
  await press(phone, 'English');
  const before = (await playing(phone)).played;
  await press(phone, 'Download');
  // Android asks: older versions whether the app may write there, newer ones whether it may tell how far it is.
  // Without the second it works all the same.
  if (API < 29) await phone.tapText(/^allow$/i);
  if (API >= 33) await phone.tapText(/^don.t allow$/i);
  await says(phone, /1080p, Spanish and English/);
  await says(phone, /\d MB|\d KB/);
  await until(async () => (await saved()).length === 1, 'the file', 60_000);
  assert.deepEqual(await saved(), ['./Un vídeo doblado.mkv']);
  assert.deepEqual(await inside(`${MOVIES}/Un vídeo doblado.mkv`), ['video h264', 'audio opus spa', 'audio aac eng', 'subtitle subrip eng']);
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
  assert.equal((await shell(`find ${OWN}/downloads ${OWN}/unfinished -name 'cookies*'`)).trim(), '', 'the sign-in never stays behind');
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
  // Between the phone's clock and the window's upper edge.
  const edge = () => phone.window.evaluate<number>('mozInnerScreenY * devicePixelRatio');
  const dots = Number((await shell('wm density')).match(/\d+/g)!.at(-1)) / 160;
  await tapAt({ x: width / 2, y: (await edge()) - (20 + 20) * dots });
  await until(async () => !(await open()), 'a tap beside it to close it');

  await phone.video.touch('sway-button');
  await until(open, 'the window');
  await pause(800);
  // At its handle, a finger's width below its upper edge.
  await swipe({ x: width / 2, y: (await edge()) - 10 }, { x: width / 2, y: height * 0.8 });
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
    await share(`Look at this: https://youtu.be/${video}?si=tracker`);
    await until(async () => (await asked().catch(() => [])).some(({ address }) => address.endsWith(`v=${video}`)), 'that video to be looked at', 30_000);
    await says(phone, 'Un vídeo doblado');
    await press(phone, 'Download');
    await says(phone, /1080p, Spanish/);
    await phone.window.touch('#tab-download');
  }
  await until(async () => (await saved()).length === 2, 'both files', 60_000);
  assert.deepEqual((await saved()).map((name) => name.replace(/\(\d\)/, '(n)')).sort(), ['./Un vídeo doblado (n).mkv', './Un vídeo doblado.mkv']);
}, { site, minutes: 3 });

phoneTest('a name that Android refuses is no reason to lose a video', async (phone) => {
  await answer();
  // What is left when another app's video was deleted without Android noticing.
  await shell(`content insert --uri content://media/external/video/media --bind "_data:s:/storage/emulated/0/Movies/SwayDown/Un vídeo doblado.mkv" --bind _display_name:s:"Un vídeo doblado.mkv"; rm -f "${MOVIES}/Un vídeo doblado.mkv"`);
  await share('https://youtu.be/first');
  await says(phone, 'Un vídeo doblado');
  await press(phone, 'Download');
  await until(async () => (await saved()).length === 1, 'the file', 60_000);
  await says(phone, /1080p, \d+ KB/);
}, { site, minutes: 2 });

phoneTest('a playlist goes into a folder of its own, and what was cut off goes on', async (phone) => {
  await songs(phone, 3);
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
  assert.deepEqual(await saved(), [1, 2, 3].map((place) => `./Songs - for the road/${place} - Song ${place}.mkv`));
}, { site, minutes: 4 });

const service = async () => /ServiceRecord.*DownloadService/.test(await shell(`dumpsys activity services ${PACKAGE}`));

phoneTest('a playlist goes on to its end with the phone locked and in deep sleep, and the notification says so', async (phone) => {
  await songs(phone, 9);
  for (const file of ['picture.mp4', 'sound-es.webm']) server.moods.set(file, 'slow');
  await press(phone, 'Download 9 videos');
  await noted(/9 videos on their way[\s\S]*\d+.* of \d+/);
  await phone.key('SLEEP');
  await shell('dumpsys battery unplug; dumpsys deviceidle enable; dumpsys deviceidle force-idle deep');
  try {
    await pause(6000);
    assert.equal((await shell('dumpsys deviceidle get deep')).trim(), 'IDLE');
    assert.ok(await service(), 'they are still on their way');
    // The test's internet comes in through the cable, which Android never shuts off. This is what it does to the rest.
    const uid = (await shell(`dumpsys package ${PACKAGE} | grep -m1 -oE '(userId|appId)=[0-9]+'`)).replace(/\D/g, '');
    const net = (await shell(`dumpsys netpolicy | grep -E 'UID=${uid} ' || true`)).trim();
    console.log(net);
    if (API >= 33) assert.match(net, /effective=NONE/, 'Android leaves it the internet in deep sleep');
    await until(async () => (await saved()).length === 9, 'all nine files', 90_000);
    await noted(/9 videos saved on this phone/);
    assert.equal((await shell('dumpsys deviceidle get deep')).trim(), 'IDLE');
    assert.equal(await service(), false);
  } finally {
    server.moods.clear();
    await shell('dumpsys deviceidle unforce; dumpsys battery reset');
  }
}, { site, minutes: 4 });

phoneTest('when Android ends the extensions to save memory, a download goes on by itself', async (phone) => {
  await answer();
  await share('https://youtu.be/first');
  await says(phone, 'Un vídeo doblado');
  server.moods.set('sound-es.webm', 'slow');
  await press(phone, 'Download');
  await until(service, 'the service');
  await phone.key('HOME');
  await pause(1000);
  // They live in one of the engine's processes, which is named after them only inside.
  const processes = await shell(`ps -A -o PID,NAME | grep '${PACKAGE}:' | while read id name; do echo "$id $(cat /proc/$id/comm) $name"; done`);
  const id = /^(\d+) WebExtensions/m.exec(processes)?.[1];
  assert.ok(id, `no process for extensions among\n${processes}`);
  await shell(`kill -9 ${id}`);
  await pause(500);
  assert.deepEqual(await saved(), []);
  await until(async () => (await saved()).length === 1, 'the file', 60_000);
  await until(async () => !(await service()), 'the service to end');
  server.moods.clear();
}, { site, minutes: 3 });

phoneTest('the notification stops them, and what does not fit is not begun', async (phone) => {
  const video = server.video();
  await answer({ huge: { ...video, title: 'Enormous', formats: video.formats!.map((format) => ({ ...format, filesize: 10 ** 13 })) } });
  await share('https://youtu.be/first');
  await says(phone, 'Un vídeo doblado');
  server.moods.set('sound-es.webm', 'crawl');
  try {
    await press(phone, 'Download');
    await until(service, 'the service');
    await phone.key('HOME');
    await shell('cmd statusbar expand-notifications');
    await phone.tapText(/^stop$/i);
    await until(async () => !(await service()), 'the downloads to stop');
    await shell('cmd statusbar collapse');
  } finally {
    server.moods.clear();
  }
  await shell(`am start -a io.github.gmwester.swaydown.DOWNLOADS -n ${PACKAGE}/io.github.gmwester.swaydown.MainActivity`);
  await says(phone, 'Stopped');
  assert.deepEqual(await saved(), []);

  await share('https://youtu.be/huge');
  await says(phone, 'Enormous');
  await press(phone, 'Download');
  await says(phone, /There is no room left/);
}, { site, minutes: 3 });

phoneTest('when the hours Android allows are over it rests, and goes on when the app is opened', async (phone) => {
  await answer();
  // Ten seconds instead of six hours.
  await shell('device_config put activity_manager data_sync_fgs_timeout_duration 10000');
  try {
    await share('https://youtu.be/first');
    await says(phone, 'Un vídeo doblado');
    server.moods.set('sound-es.webm', 'crawl');
    await press(phone, 'Download');
    await until(service, 'the service');
    const id = await shell(`pidof ${PACKAGE}`);
    await phone.key('HOME');
    await until(async () => !(await service()), 'the service to end', 40_000);
    // Whoever does not end in time is ended by Android.
    await pause(12_000);
    assert.equal(await shell(`pidof ${PACKAGE}`), id);
    assert.match(await shell(`cat ${OWN}/diary.txt`), /Android wants the downloads to rest/);
    assert.deepEqual(await saved(), []);
    server.moods.clear();
    await phone.open();
    await until(async () => (await saved()).length === 1, 'the file', 60_000);
  } finally {
    server.moods.clear();
    await shell('device_config delete activity_manager data_sync_fgs_timeout_duration');
  }
}, { site, minutes: 4, unless: API < 35 && 'without such a limit' });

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
  assert.equal((await inside('/sdcard/Movies/Elsewhere/Un vídeo doblado.mkv'))[0], 'video h264');

  await shell('rm -rf /sdcard/Movies/Elsewhere');
  await phone.window.touch('#tab-download');
  await press(phone, 'Download');
  await says(phone, "SwayDown isn't allowed to save in that folder. Choose another one.");
}, { site, minutes: 4, unless: API < 29 && 'an older window for picking folders' });
