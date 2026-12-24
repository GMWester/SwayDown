// The video goes on in Android's small window above other apps when SwayDown is left.

import assert from 'node:assert/strict';
import { readPng } from '../packaging/picture.ts';
import { edges, showsVideo, shrink, small, swipe } from './fingers.ts';
import { API, displaySize, FLOATS, goAway, html, NO_PHOTOS, PACKAGE, pause, phoneTest, shell, until, type Phone } from './harness.ts';
import { player, playing, press, site, watch } from './player.ts';

const DISPLAY = await displaySize();
const unless = !FLOATS && 'this phone has no floating windows';

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Where SwayDown's floating window is, if there is one. */
async function floating(): Promise<Box | undefined> {
  const stacks = (await shell('am stack list')).split(/(?=(?:RootTask|Stack) id=)/);
  // The oldest versions have one for floating windows, with a number of its own.
  const mine = stacks.find((one) => one.includes(PACKAGE) && (/mWindowingMode=pinned/.test(one) || (API < 28 && /^Stack id=4 /.test(one))));
  const [left, top, right, bottom] = (/ bounds=\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]/.exec(mine ?? '') ?? []).slice(1).map(Number);
  // On its way there it is as large as the display for a moment.
  return bottom === undefined || right! - left! >= DISPLAY[0] ? undefined : { left: left!, top: top!, right: right!, bottom };
}

/** Once it has stopped moving. */
async function settled(): Promise<Box> {
  let last = await until(floating, 'the floating window');
  return until(async () => {
    const now = await floating();
    const still = now && JSON.stringify(now) === JSON.stringify(last) && now;
    if (now) last = now;
    if (!still) await pause(400);
    return still;
  }, 'the floating window to come to rest');
}

const shape = ({ left, top, right, bottom }: Box) => (right - left) / (bottom - top);

/** The share of the floating window that shows the video. */
async function share(phone: Phone, box: Box): Promise<number> {
  const photo = readPng(await phone.photo());
  let [green, all] = [0, 0];
  // Newer versions round its corners.
  for (let x = box.left + 30; x < box.right - 30; x += 7) {
    for (let y = box.top + 30; y < box.bottom - 30; y += 7) {
      const [r, g, b] = photo.at(x, y);
      all += 1;
      if (Math.abs(r - 2) < 24 && Math.abs(g - 159) < 24 && Math.abs(b - 66) < 24) green += 1;
    }
  }
  return green / all;
}

/** Leaves the app, once Android knows that something plays there. */
async function leave(phone: Phone): Promise<void> {
  await pause(1000);
  await phone.key('HOME');
}

for (const from of ['large', 'small'] as const) {
  phoneTest(`left while the video is ${from}, it floats, and nothing else of the app does`, async (phone) => {
    await watch(phone, '/watch?v=first&loop');
    if (from === 'small') await shrink(phone);
    await phone.video.evaluate('(gap = 0, window.mark = [innerWidth, innerHeight].join())');
    await leave(phone);
    const box = await settled();
    assert.ok(Math.abs(shape(box) - 16 / 9) < 0.08, `its shape is ${JSON.stringify(box)}`);
    // Android shows its own buttons on it for the first few seconds. Later it is all video, but for the number in
    // the middle of the stand-in's.
    await pause(3000);
    if (!NO_PHOTOS) {
      await until(async () => {
        const now = await share(phone, box);
        return now > 0.85 || Promise.reject(new Error(`${now} of it is`));
      }, 'nothing but the video to be in it', 15_000);
    }
    // The page has kept its size and has not noticed anything.
    assert.deepEqual(await phone.video.evaluate('[window.mark === [innerWidth, innerHeight].join(), seen.length, gap < 1.5, document.hidden]'), [true, 0, true, false]);
    await phone.open();
    await until(async () => !(await floating()), 'the app to be back');
    await pause(800);
    assert.equal((await playing(phone)).paused, false);
    assert.equal(await phone.page.evaluate('document.hidden'), from === 'large');
  }, { site, unless });
}

phoneTest('locked, there is only the sound, and closing the window ends the video', async (phone) => {
  await watch(phone, '/watch?v=first&loop');
  await phone.key('SLEEP');
  await pause(1500);
  assert.equal(await floating(), undefined);
  assert.equal((await playing(phone)).paused, false);
  await phone.key('WAKEUP');
  await shell('wm dismiss-keyguard');
  await phone.open();
  await leave(phone);
  const { left, top, right, bottom } = await settled();
  await pause(1000);
  // Dragged to the cross that appears at the bottom. The oldest versions want it over the edge.
  const [width, height] = DISPLAY;
  const dots = Number((await shell('wm density')).match(/\d+/g)!.at(-1)) / 160;
  await swipe({ x: (left + right) / 2, y: (top + bottom) / 2 }, { x: width / 2, y: height - (API < 30 ? 4 : 100 * dots) }, 1500);
  await until(async () => !(await floating()), 'the window to be gone');
  await until(async () => (await playing(phone)).paused, 'the video to end');
}, { site, unless });

phoneTest('paused, or with the floating window switched off, nothing floats', async (phone) => {
  await watch(phone, '/watch?v=first&loop');
  await press(phone, 'Pause');
  await until(async () => (await playing(phone)).paused, 'the video to stop');
  // Android takes a moment to hear of it. Nobody is quicker than that.
  await pause(500);
  await phone.key('HOME');
  await pause(1500);
  assert.equal(await floating(), undefined);
  await phone.open();
  await phone.turn('Floating window');
  await phone.video.evaluate('void video.play()');
  await until(async () => !(await playing(phone)).paused, 'the video to go on');
  await phone.key('HOME');
  await pause(2000);
  assert.equal(await floating(), undefined);
  assert.equal((await playing(phone)).paused, false, 'the sound goes on');
}, { site, unless });

phoneTest('a tall video floats tall, and one without sound floats, too', async (phone) => {
  await watch(phone, '/watch?v=first&loop&shape=tall&muted');
  await leave(phone);
  const box = await settled();
  assert.ok(Math.abs(shape(box) - 9 / 16) < 0.08, `its shape is ${JSON.stringify(box)}`);
  assert.equal((await playing(phone)).paused, false);
}, { site, unless });

phoneTest('the switches can be reached while a video floats', async (phone) => {
  await watch(phone, '/watch?v=first&loop');
  await leave(phone);
  await settled();
  // As from the app's icon.
  await shell(`am start -a android.intent.action.VIEW -f 0x10004000 -n ${PACKAGE}/io.github.gmwester.swaydown.DetailsActivity`);
  await until(async () => /Block ads and trackers/.test(await phone.screen()), 'the switches');
  assert.equal((await playing(phone)).paused, false);
  await phone.open();
  await until(async () => !(await floating()), 'the app to be back');
  assert.equal((await playing(phone)).video, 'first');
}, { site, unless });

phoneTest('whoever comes back finds everything as it was, however quick they are', async (phone) => {
  // Android 14 and 16 lose their hold of an app that comes back while its window is on the way to being small. So
  // there nobody comes back before that is over. On older versions the phone itself does it, in one go.
  const moments = API < 31 ? [0, 0.3, 1, 3] : [null, null];
  const away = async (seconds: number | null, floats: boolean) => {
    if (seconds === null) {
      await goAway(phone, floats);
      return phone.open();
    }
    await shell(`input keyevent HOME; sleep ${seconds}; am start -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n ${PACKAGE}/io.github.gmwester.swaydown.MainActivity`);
  };
  await watch(phone, '/watch?v=one&loop');
  await pause(1000);
  const before = await edges(phone);
  const asBefore = (when: string) =>
    until(async () => {
      const now = await edges(phone);
      return (['left', 'top', 'right', 'bottom'] as const).every((side) => Math.abs(now[side] - before[side]) <= 8) || Promise.reject(new Error(JSON.stringify(now)));
    }, `the video to be where it was, ${when}`);
  for (const seconds of moments) {
    await phone.video.evaluate('video.play()');
    await pause(1000);
    await away(seconds, true);
    await asBefore(`after ${seconds} s`);
    // Paused in the very moment in which somebody leaves.
    await phone.video.evaluate('video.pause()');
    await away(seconds, false);
    await asBefore(`paused, after ${seconds} s`);
  }
  await shrink(phone);
  await phone.video.evaluate('video.play()');
  await pause(1000);
  await phone.video.evaluate('video.pause()');
  await away(moments[1]!, false);
  await until(async () => {
    const spot = await small(phone);
    return showsVideo(phone, { ...spot, x: spot.x - spot.width * 0.3 });
  }, 'the small video');
  assert.match(await phone.screen(), /Video one/);
}, { site: (request) => player(request) ?? html('<h1>Start</h1>', '<meta name="viewport" content="width=device-width">'), unless: unless || NO_PHOTOS, minutes: 3 });
