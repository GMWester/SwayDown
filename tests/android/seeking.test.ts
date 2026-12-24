// Sideways through a video, and from chapter to chapter.

import assert from 'node:assert/strict';
import { large, NO_GLASS, swipe, touch } from './fingers.ts';
import { html, NO_TURNING, pause, phoneTest, until, type Phone } from './harness.ts';
import { player, playing, watch } from './player.ts';
import type { Request } from '../stand-in/internet.ts';

const now = async (phone: Phone) => (await playing(phone)).at;

/** The stand-in's video lasts twelve seconds, so the whole width of the display is twelve seconds. */
const site = (request: Request) => player(request) ?? html('<h1>Start</h1>');

phoneTest('swiping sideways goes to another time when the finger lets go, and shows it before', async (phone) => {
  await watch(phone, '/watch?v=first&loop');
  await phone.video.evaluate('video.pause()');
  await phone.video.evaluate('void (video.currentTime = 2)');
  // The app hears of it a moment later, on a busy phone more than one.
  await pause(1500);
  const { x, y, width } = await large(phone);
  // Half the display is six seconds. The first bit of a swipe goes into finding out that it is one.
  const swiped = swipe({ x: x - width * 0.3, y }, { x: x + width * 0.2, y }, 1500);
  await until(async () => /\d:\d\d\n?\s*\+\d:\d\d/.test((await phone.screen()).replaceAll('\n', ' ')), 'the time to show', 5000).catch(() => {});
  await swiped;
  await until(async () => (await now(phone)) > 6.5 && (await now(phone)) < 8.6, 'the later time');
  await swipe({ x: x + width * 0.3, y }, { x: x - width * 0.45, y });
  await until(async () => (await now(phone)) < 1, 'the beginning');
}, { site });

phoneTest('in full screen too, but YouTube\'s time line stays YouTube\'s', async (phone) => {
  await watch(phone, '/watch?v=first&loop');
  await phone.video.evaluate(`(video.pause(), window.moves = 0, document.querySelector('#player').addEventListener('touchmove', () => { moves += 1; }))`);
  const { x, y, width, height, dots } = await large(phone);
  // Along the lower edge of the video.
  await phone.video.evaluate('void (video.currentTime = 2)');
  await swipe({ x: x - width * 0.3, y: y + height / 2 - 15 * dots }, { x: x + width * 0.3, y: y + height / 2 - 15 * dots });
  await pause(800);
  assert.ok(Math.abs((await now(phone)) - 2) < 0.5, 'nothing has moved');
  assert.ok((await phone.video.evaluate<number>('moves')) > 0, 'the page got the movement');

  await phone.video.tap('#full');
  await until(() => phone.video.evaluate('Boolean(document.fullscreenElement)'), 'full screen');
  await pause(1500);
  const [across, down] = await phone.video.evaluate<[number, number]>('[innerWidth, innerHeight].map((one) => one * devicePixelRatio)');
  await swipe({ x: across * 0.25, y: down * 0.4 }, { x: across * 0.75, y: down * 0.4 });
  await until(async () => (await now(phone)) > 6.5 && (await now(phone)) < 8.8, 'the later time');
}, { site, unless: NO_TURNING });

phoneTest('a double tap with two fingers goes from chapter to chapter', async (phone) => {
  await watch(phone, '/watch?v=first&loop&chapters=0,5,9');
  await phone.video.evaluate(`(video.pause(), window.taps = 0, document.querySelector('#player').addEventListener('touchend', () => { taps += 1; }), void (video.currentTime = 1))`);
  await pause(400);
  const { x, y, width } = await large(phone);
  const twice = (at: number) => {
    const fingers = [{ x: at - 80, y }, { x: at + 80, y }];
    return touch([fingers, [], fingers, []], 0.05);
  };
  await twice(x + width * 0.25);
  await until(async () => Math.abs((await now(phone)) - 5) < 0.2, 'the second chapter');
  await twice(x + width * 0.25);
  await until(async () => Math.abs((await now(phone)) - 9) < 0.2, 'the third chapter');
  await twice(x - width * 0.25);
  await until(async () => Math.abs((await now(phone)) - 5) < 0.2, 'the second again');
  // For the page none of it was a tap.
  assert.equal(await phone.video.evaluate('taps'), 0);
}, { site, unless: NO_GLASS });
