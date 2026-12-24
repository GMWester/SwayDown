// A video becomes small with a swipe, and everything that can be done with it then.

import assert from 'node:assert/strict';
import { isLarge, large, showsVideo, shrink, small, swipe } from './fingers.ts';
import { tapAt } from './glass.ts';
import { displaySize, FLOATS, html, NO_PHOTOS, PACKAGE, pause, phoneTest, shell, until } from './harness.ts';
import { readPng } from '../packaging/picture.ts';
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
    '<meta name="viewport" content="width=device-width, initial-scale=1"><style>body { margin: 0; padding-bottom: 48px; background: white; }</style>',
  );

phoneTest('swiped down, the video is small above YouTube\'s bar and plays on', async (phone) => {
  await watch(phone, '/watch?v=one&loop');
  const before = await large(phone);
  await phone.video.evaluate('(gap = 0, window.mark = 1)');
  await shrink(phone);
  if (!NO_PHOTOS) {
    const spot = await small(phone);
    // Off its middle, where the number is.
    await until(() => showsVideo(phone, { ...spot, x: spot.x - spot.width * 0.3 }), 'the video to be in the small player');
    assert.equal(await showsVideo(phone, { x: before.x * 0.5, y: before.y }), false, 'and no longer where it was');
  }
  assert.match(await phone.screen(), /Video one/);
  // YouTube is as usable as ever.
  await phone.page.touch('#tab');
  await phone.page.touch('#count');
  await until(() => phone.page.evaluate(`[document.querySelector('#tab').textContent, document.querySelector('#count').textContent].join() === '1,1'`), 'both taps to count');
  await phone.page.evaluate('scrollTo(0, 1e6)');
  await until(() => phone.page.evaluate(`document.querySelector('#last').getBoundingClientRect().bottom <= innerHeight - 48 - 64`), 'the last entry to be above the small player');
  // The video has not noticed any of it.
  assert.deepEqual(await phone.video.evaluate('[window.mark, seen.length, gap < 1, document.hidden]'), [1, 0, true, false]);
}, { site });

phoneTest('a tap or a swipe up brings it back', async (phone) => {
  await watch(phone, '/watch?v=one&loop');
  await phone.video.evaluate('window.mark = 1');
  for (const back of ['tap', 'swipe']) {
    await shrink(phone);
    const spot = await small(phone);
    if (back === 'tap') await tapAt(spot);
    else await swipe(spot, { x: spot.x, y: spot.y * 0.3 });
    await until(() => isLarge(phone), `the video to be large after a ${back}`);
    await pause(600);
    if (!NO_PHOTOS) {
      const { x, y } = await large(phone);
      assert.ok(await showsVideo(phone, { x: x * 0.5, y }), `large after a ${back}`);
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
  await swipe({ x: x * 0.5, y: y + height * 0.15 }, { x: x * 0.5, y: y - height * 0.15 });
  assert.ok((await phone.video.evaluate<number>('moves')) > 0, 'the swipe up is for the page');
  await swipe({ x, y: y + height * 2 }, { x, y: y + height });
  await until(() => phone.video.evaluate('scrollY > 50'), 'the page to scroll');
  // It goes on a little by itself after a swipe, further on some phones than on others.
  await until(async () => {
    await swipe({ x, y: y + height }, { x, y: y + height * 2 });
    await pause(500);
    return phone.video.evaluate('scrollY < 50');
  }, 'the page to scroll back');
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

phoneTest('a paused video is still to be seen when the app comes back, large and small', async (phone) => {
  await watch(phone, '/watch?v=one&loop');
  const { x, y } = await large(phone);
  // Paused in the very moment the app is left, too.
  const comeBack = async () => {
    await phone.video.evaluate('video.play()');
    await pause(700);
    await phone.video.evaluate('video.pause()');
    await phone.key('HOME');
    await pause(2500);
    await phone.open();
  };
  for (let times = 0; times < 3; times += 1) {
    await comeBack();
    await until(() => showsVideo(phone, { x: x * 0.5, y }), 'the large video');
  }
  // All of its page, not only the video.
  const [width, height] = await displaySize();
  assert.ok(readPng(await phone.photo()).at(Math.round(width * 0.9), Math.round(height * 0.7)).every((part) => part > 200), 'the page below the video');
  await shrink(phone);
  for (let times = 0; times < 3; times += 1) {
    await comeBack();
    await until(async () => {
      const spot = await small(phone);
      return showsVideo(phone, { ...spot, x: spot.x - spot.width * 0.3 });
    }, 'the small video');
  }
}, { site, unless: NO_PHOTOS, minutes: 2.5 });

phoneTest('a video that was paused in the floating window is there when that is enlarged', async (phone) => {
  await watch(phone, '/watch?v=one&loop');
  const { x, y } = await large(phone);
  for (let times = 0; times < 5; times += 1) {
    await phone.video.evaluate('video.play()');
    await pause(900);
    await phone.key('HOME');
    await pause(1500);
    await phone.video.evaluate('video.pause()');
    await pause(1500);
    await phone.open();
    await pause(600);
    await until(() => showsVideo(phone, { x: x * 0.5, y }), `the large video, time ${times + 1}`);
  }
  // Whether it had to be asked for, and how often.
  console.log((await shell(`grep -E 'black|floats' /data/data/${PACKAGE}/files/diary.txt || true`)).trim());
}, { site, unless: NO_PHOTOS || (!FLOATS && 'without floating windows'), minutes: 2.5 });

phoneTest('a Short makes room for it, with its title and buttons at the edge', async (phone) => {
  const height = () => phone.page.evaluate<number>('innerHeight');
  await phone.page.evaluate(`document.querySelector('ytm-pivot-bar-renderer').remove()`);
  await phone.page.evaluate(`history.pushState(null, '', '/shorts/abc')`);
  await pause(800);
  const before = await height();
  await watch(phone, '/watch?v=one&loop');
  await shrink(phone);
  await until(async () => Math.abs((await height()) - (before - 64)) < 2, 'the Short to make room');
  if (!NO_PHOTOS) {
    // Black goes on behind the phone's clock.
    const [red, green, blue] = readPng(await phone.photo()).at(4, 4);
    assert.ok(red + green + blue < 30, `the strip above is ${red} ${green} ${blue}`);
  }
  await phone.page.evaluate(`history.pushState(null, '', '/')`);
  await until(async () => (await height()) === before, 'any other page to have all of it');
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
  assert.ok(await showsVideo(phone, { ...spot, x: spot.x - spot.width * 0.3 }), 'the video');
  assert.equal(await showsVideo(phone, { ...spot, x: spot.x + spot.width * 0.8 }), false, 'and nothing of it beside it');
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
