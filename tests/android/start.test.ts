import assert from 'node:assert/strict';
import { API, html, NO_TURNING, PACKAGE, pause, phoneTest, shell, until } from './harness.ts';
import { player, playing, watch } from './player.ts';
import type { Request } from '../stand-in/internet.ts';

const site = ({ url }: Request) => html(`<h1>${url.pathname}</h1><a id="on" href="/playlist?list=abc">A playlist</a>`);

phoneTest('it opens YouTube as Firefox does', async (phone) => {
  assert.equal(await phone.page.address(), 'https://m.youtube.com/');
  assert.match(await phone.page.evaluate('navigator.userAgent'), /^Mozilla\/5\.0 \(Android \d+; Mobile; rv:\d+\.0\) Gecko\/\d+\.0 Firefox\/\d+\.0$/);
}, { site });

phoneTest('without internet it says so, and goes on by itself once there is one', async (phone) => {
  await until(async () => (await phone.screen()).includes("YouTube can't be reached"), 'the message', 20_000);
  await phone.internet.start();
  await until(() => phone.page.evaluate(`document.querySelector('h1')?.textContent === '/'`), 'the page', 20_000);
  await until(async () => !(await phone.screen()).includes("can't be reached"), 'the message to go');
}, { site, offline: true });

phoneTest('the page stays as it is when the phone turns, turns dark, or the window is closed', async (phone) => {
  await phone.page.evaluate('window.mine = 1');
  if (!NO_TURNING) {
    await shell('settings put system user_rotation 1');
    await until(() => phone.page.evaluate('innerWidth > innerHeight'), 'the page to turn');
  }
  await shell('cmd uimode night yes');
  // Below Android 10 there is no such switch.
  if (API >= 29) {
    await until(() => phone.page.evaluate(`matchMedia('(prefers-color-scheme: dark)').matches`), 'the page to turn dark');
  }
  // Android closes windows nobody sees when it needs the memory. This makes it do so at once.
  await shell('settings put global always_finish_activities 1');
  await phone.key('HOME');
  await until(async () => !(await shell('dumpsys activity activities')).includes(`Hist #0: ActivityRecord{`) || !(await shell(`dumpsys activity activities | grep -c 'ActivityRecord.*${PACKAGE}' || true`)).match(/^[1-9]/), 'the window to be gone').catch(() => {});
  await phone.open();
  assert.equal(await phone.page.evaluate('window.mine'), 1);
}, { site });

phoneTest('the same page comes back when Android ended it to save memory', async (phone) => {
  await phone.page.open('/playlist?list=abc');
  await phone.page.evaluate('window.mine = 1');
  await phone.key('HOME');
  await pause(1000);
  const pages = [...(await shell('ps -A -o PID,NAME')).matchAll(new RegExp(`(\\d+) ${PACKAGE}:\\S*tab`, 'g'))].map(([, id]) => id);
  assert.ok(pages.length > 0, 'a process for pages');
  await shell(`kill -9 ${pages.join(' ')}`);
  await phone.open();
  await until(() => phone.page.evaluate(`location.pathname + location.search === '/playlist?list=abc' && document.querySelector('h1').textContent === '/playlist' && !window.mine`), 'the page', 20_000);
}, { site });

phoneTest('Back goes back, and from the first page out of the app without ending it', async (phone) => {
  await phone.page.evaluate('window.mine = 1');
  await phone.page.tap('#on');
  await until(async () => (await phone.page.address()).endsWith('/playlist?list=abc'), 'the playlist');
  await phone.key('BACK');
  await until(async () => (await phone.page.address()) === 'https://m.youtube.com/', 'the first page');
  await phone.page.evaluate('window.mine = 1');
  await phone.key('BACK');
  await until(async () => !(await shell('dumpsys window | grep mCurrentFocus')).includes(PACKAGE), 'the home screen');
  await phone.open();
  assert.equal(await phone.page.evaluate('window.mine'), 1);
}, { site });

phoneTest('leaving it before YouTube is there and coming back does not get it stuck', async (phone) => {
  for (const moment of [0, 150, 300, 450, 600, 750, 900]) {
    await shell(`am force-stop ${PACKAGE}`);
    phone.requests.length = 0;
    await phone.open();
    await pause(moment);
    await phone.key('HOME');
    await pause(300);
    await phone.open();
    await until(() => phone.requests.some(({ url }) => url.hostname === 'm.youtube.com' && url.pathname === '/'), `YouTube, after leaving at ${moment} ms`);
  }
}, { site, minutes: 3 });

phoneTest('after Android ended the whole app, the page and the video are there again', async (phone) => {
  await phone.page.evaluate(`(history.pushState(null, '', '/@below'), void 0)`);
  await watch(phone, '/watch?v=first&loop');
  await phone.video.evaluate('void (video.pause(), video.currentTime = 7)');
  await pause(500);
  // Only on the page that is left behind does the engine say what was there. Android ends no app before that.
  await phone.key('HOME');
  await until(async () => /Off the display\s*$/.test(await shell(`cat /data/data/${PACKAGE}/files/diary.txt`)), 'the app to leave the display');
  await pause(1500);
  await shell(`kill -9 $(pidof ${PACKAGE})`);
  await pause(1500);
  await phone.open();
  await phone.find();
  await until(() => phone.video.evaluate(`document.querySelector('h1')?.textContent === 'first'`), 'the video', 20_000);
  const address = await phone.video.address();
  assert.match(address, /\/watch\?v=first&loop(=)?&t=[67]s$/);
  await until(() => phone.page.evaluate(`location.pathname === '/@below'`), 'the page below');
  // Nobody expects a sound now.
  await pause(1000);
  assert.deepEqual(await phone.video.evaluate('[video.paused, played]'), [true, 0]);
  await phone.video.touch('#play');
  await until(async () => (await playing(phone)).played > 0.5, 'the video to go on');
}, { site: (request) => player(request) ?? site(request), minutes: 2 });

phoneTest('ended in the middle of its very first start, it starts the next time', async (phone) => {
  for (const after of [500, 1000, 1500, 2000, 3000]) {
    await shell(`am force-stop ${PACKAGE}; pm clear ${PACKAGE}; am start -n ${PACKAGE}/io.github.gmwester.swaydown.MainActivity`);
    await pause(after);
    const started = Date.now();
    // Waits for the page.
    await phone.restart();
    console.log(`Ended after ${after} ms, the next start took ${Date.now() - started} ms`);
  }
}, { site: () => html('<h1>Start</h1>'), minutes: 3 });
