// A video becomes small with a swipe, and everything that can be done with it then.

import assert from 'node:assert/strict';
import { readPng } from '../packaging/picture.ts';
import { html, NO_PHOTOS, PACKAGE, pause, phoneTest, shell, until, type Phone } from './harness.ts';
import { player, playing, watch } from './player.ts';
import type { Request } from '../stand-in/internet.ts';

/** The start page has YouTube's bar at the bottom, and a Short with sound. */
const site = (request: Request) =>
  player(request) ??
  html(
    `<h1>Start</h1><button id="count" onclick="this.textContent = Number(this.textContent) + 1">0</button>
    <p><video id="short" src="/tall.webm" loop playsinline width="90" height="160"></video><button id="sound" onclick="document.querySelector('#short').play()">Play the Short</button></p>
    <div style="height: 200vh"></div><p id="last">The last entry</p>
    <ytm-pivot-bar-renderer style="position: fixed; inset: auto 0 0; height: 48px; background: #ddd; display: block"><button id="tab" onclick="this.textContent = Number(this.textContent) + 1">0</button></ytm-pivot-bar-renderer>`,
    '<meta name="viewport" content="width=device-width, initial-scale=1"><style>body { margin: 0; background: white; }</style>',
  );

interface Spot {
  x: number;
  y: number;
}

/** The middle of the large video, in dots of the display, and how many of them make one of the page's. */
const large = (phone: Phone) =>
  phone.video.evaluate<Spot & { width: number; height: number; dots: number }>(
    `(() => { const box = document.querySelector('#v').getBoundingClientRect(); const dots = devicePixelRatio; return { x: (mozInnerScreenX + box.x + box.width / 2) * dots, y: (mozInnerScreenY + box.y + box.height / 2) * dots, width: box.width * dots, height: box.height * dots, dots }; })()`,
  );

/** The middle of the small video: 64 high, on YouTube's bar at the left edge. */
async function small(phone: Phone, shape = 16 / 9): Promise<Spot> {
  const { dots, floor } = await phone.page.evaluate<{ dots: number; floor: number }>('({ dots: devicePixelRatio, floor: (mozInnerScreenY + innerHeight - 48) * devicePixelRatio })');
  return { x: (32 * shape) * dots, y: floor - 32 * dots };
}

const swipe = (from: Spot, to: Spot, time = 250) => shell(`input swipe ${[from.x, from.y, to.x, to.y, time].map(Math.round).join(' ')}`);
const isLarge = (phone: Phone) => phone.page.evaluate<boolean>('document.hidden');

/** Whether the video is to be seen at a place. The slim phone with Android 17 takes no photos. */
async function shows(phone: Phone, { x, y }: Spot): Promise<boolean> {
  const [red, green, blue] = readPng(await phone.photo()).at(Math.round(x), Math.round(y));
  return Math.abs(red - 2) < 14 && Math.abs(green - 159) < 14 && Math.abs(blue - 66) < 14;
}

async function shrink(phone: Phone): Promise<void> {
  const { x, y, height } = await large(phone);
  // Beside the middle, where the stand-in's video has a number.
  await swipe({ x: x * 0.5, y }, { x: x * 0.5, y: y + height * 4 });
  await until(async () => !(await isLarge(phone)), 'the page below to be there again');
  await pause(600);
}

phoneTest('swiped down, the video is small above YouTube\'s bar and plays on', async (phone) => {
  await watch(phone, '/watch?v=one&loop');
  const before = await large(phone);
  await phone.video.evaluate('(gap = 0, window.mark = 1)');
  await shrink(phone);
  if (!NO_PHOTOS) {
    const spot = await small(phone);
    // Off its middle, where the number is.
    assert.ok(await shows(phone, { ...spot, x: spot.x * 0.4 }), 'the video is in the small player');
    assert.equal(await shows(phone, { x: before.x * 0.5, y: before.y }), false, 'and no longer where it was');
  }
  assert.match(await phone.screen(), /Video one/);
  // YouTube is as usable as ever.
  await phone.page.touch('#tab');
  await phone.page.touch('#count');
  assert.deepEqual(await phone.page.evaluate(`[document.querySelector('#tab').textContent, document.querySelector('#count').textContent]`), ['1', '1']);
  await phone.page.evaluate('scrollTo(0, 1e6)');
  await until(() => phone.page.evaluate(`document.querySelector('#last').getBoundingClientRect().bottom < innerHeight - 48 - 64 + 24`), 'the last entry to be above the small player');
  // The video has not noticed any of it.
  assert.deepEqual(await phone.video.evaluate('[window.mark, seen.length, gap < 1, document.hidden]'), [1, 0, true, false]);
}, { site });

phoneTest('a tap or a swipe up brings it back', async (phone) => {
  await watch(phone, '/watch?v=one&loop');
  await phone.video.evaluate('window.mark = 1');
  for (const back of ['tap', 'swipe']) {
    await shrink(phone);
    const spot = await small(phone);
    if (back === 'tap') await shell(`input tap ${Math.round(spot.x)} ${Math.round(spot.y)}`);
    else await swipe(spot, { x: spot.x, y: spot.y * 0.3 });
    await until(() => isLarge(phone), `the video to be large after a ${back}`);
    await pause(600);
    if (!NO_PHOTOS) {
      const { x, y } = await large(phone);
      assert.ok(await shows(phone, { x: x * 0.5, y }), `large after a ${back}`);
    }
  }
  assert.equal(await phone.video.evaluate('window.mark'), 1);
  assert.equal((await playing(phone)).video, 'one');
}, { site });

phoneTest('a short swipe does nothing, and everything else on the page is YouTube\'s', async (phone) => {
  await watch(phone, '/watch?v=one&loop');
  await phone.video.evaluate(`(window.taps = 0, window.moves = 0, document.querySelector('#player').addEventListener('click', () => { taps += 1; }), document.querySelector('#player').addEventListener('touchmove', () => { moves += 1; }))`);
  const { x, y, height, dots } = await large(phone);
  await swipe({ x: x * 0.5, y }, { x: x * 0.5, y: y + 40 * dots }, 600);
  await pause(800);
  assert.ok(await isLarge(phone));

  // A tap on the video, a swipe up on it, and scrolling below it.
  await phone.video.evaluate('(taps = 0, moves = 0)');
  await phone.video.touch('#player');
  await until(() => phone.video.evaluate('taps === 1'), 'the tap');
  await swipe({ x: x * 0.5, y: y + height * 0.3 }, { x: x * 0.5, y: y - height * 0.3 });
  assert.ok((await phone.video.evaluate<number>('moves')) > 0, 'the swipe up is for the page');
  await swipe({ x, y: y + height * 2 }, { x, y: y + height });
  await until(() => phone.video.evaluate('scrollY > 50'), 'the page to scroll');
  await swipe({ x, y: y + height }, { x, y: y + height * 2 });
  await until(() => phone.video.evaluate('scrollY < 50'), 'the page to scroll back');
  assert.ok(await isLarge(phone));
}, { site });

phoneTest('pause, play and close in the small player', async (phone) => {
  await watch(phone, '/watch?v=one&loop');
  await shrink(phone);
  await phone.tapText('Pause');
  await until(async () => (await playing(phone)).paused, 'the video to stop');
  await phone.tapText('Play');
  await until(async () => !(await playing(phone)).paused, 'the video to go on');
  await phone.tapText('Close');
  await until(async () => (await playing(phone)).paused, 'the video to end');
  assert.doesNotMatch(await phone.screen(), /Video one/);
  await until(async () => !(await shell(`dumpsys activity services ${PACKAGE}`)).includes('PlaybackService'), 'the controls to leave the lock screen');
  // The next one comes as usual.
  await watch(phone, '/watch?v=two&loop');
  assert.ok(await isLarge(phone));
}, { site });

phoneTest('swiped away sideways it ends, and a little to the side it stays', async (phone) => {
  await watch(phone, '/watch?v=one&loop');
  await shrink(phone);
  const spot = await small(phone);
  const { width } = await large(phone);
  await swipe(spot, { x: spot.x + width * 0.15, y: spot.y }, 900);
  await pause(800);
  assert.match(await phone.screen(), /Video one/);
  assert.equal((await playing(phone)).paused, false);
  await swipe(spot, { x: spot.x + width * 0.7, y: spot.y });
  await until(async () => (await playing(phone)).paused, 'the video to end');
  assert.doesNotMatch(await phone.screen(), /Video one/);
}, { site });

phoneTest('a tall video keeps its shape', async (phone) => {
  await watch(phone, '/watch?v=one&loop&shape=tall');
  await shrink(phone);
  const spot = await small(phone, 9 / 16);
  assert.ok(await shows(phone, { x: spot.x * 0.4, y: spot.y }), 'the video');
  assert.equal(await shows(phone, { x: spot.x * 2.6, y: spot.y }), false, 'and nothing of it beside it');
}, { site, unless: NO_PHOTOS });

phoneTest('a Short with sound quietens the video, and the other way round', async (phone) => {
  await watch(phone, '/watch?v=one&loop');
  await shrink(phone);
  const short = () => phone.page.evaluate<boolean>(`document.querySelector('#short').paused`);
  await phone.page.touch('#sound');
  await until(async () => (await playing(phone)).paused && !(await short()), 'only the Short to play');
  await phone.tapText('Play');
  await until(async () => !(await playing(phone)).paused && (await short()), 'only the video to play');
}, { site });
