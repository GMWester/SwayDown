// YouTube's own page and player in the finished app, moved by fingers, with a video of ours. Only runs when
// it is asked for by name: YouTube's code changes, and then this shows what no longer fits.

import assert from 'node:assert/strict';
import { own, startPage, videoPage } from '../stand-in/own-video.ts';
import type { Answer, Request } from '../stand-in/internet.ts';
import { NO_GLASS, swipe, touch, type Spot } from './fingers.ts';
import { displaySize, FLOATS, html, NO_PHOTOS, NO_TURNING, pause, phoneTest, shell, until, type Phone } from './harness.ts';
import { press } from './player.ts';

const home = await startPage();
const code = new Map<string, Promise<Answer>>();

/** YouTube's page with our data, and its code from where it always is. */
async function site(request: Request): Promise<Answer | undefined> {
  const { url } = request;
  if (/(^|\.)youtube\.com$/.test(url.hostname) && url.pathname.startsWith('/s/')) {
    const fetched = code.get(url.href) ?? fetch(url).then(async (answer) => ({
      status: answer.status,
      headers: { 'content-type': answer.headers.get('content-type') ?? 'text/plain', 'access-control-allow-origin': '*' },
      body: Buffer.from(await answer.arrayBuffer()),
    }));
    code.set(url.href, fetched);
    return fetched;
  }
  if (url.hostname === 'm.youtube.com' && url.pathname === '/watch') return page(videoPage(home, url.searchParams.get('v')!));
  if (url.hostname === 'm.youtube.com' && url.pathname === '/') return page(home);
  return own(request);
}
const page = (body: string): Answer => ({ ...html(''), body });

interface State {
  at: number;
  paused: boolean;
  speed: number;
  full: boolean;
  fit: string;
  hidden: boolean;
  /** The middle of the video on the display, and its size, in dots of the display. */
  x: number;
  y: number;
  width: number;
  height: number;
  dots: number;
}
const state = (phone: Phone) =>
  phone.video.evaluate<State>(`(() => {
    const video = document.querySelector('#movie_player video');
    const box = video.getBoundingClientRect();
    const dots = devicePixelRatio;
    return { at: video.currentTime, paused: video.paused, speed: video.playbackRate, full: Boolean(document.fullscreenElement), fit: getComputedStyle(video).objectFit, hidden: document.hidden, x: (mozInnerScreenX + box.x + box.width / 2) * dots, y: (mozInnerScreenY + box.y + box.height / 2) * dots, width: box.width * dots, height: box.height * dots, dots };
  })()`);
/** Plays from a time on, for ever: the film is short. */
const play = async (phone: Phone, at = 1) => {
  await phone.video.evaluate(`(() => { const own = document.querySelector('#movie_player'); document.querySelector('#movie_player video').loop = true; own.unMute(); own.seekTo(${at}); own.playVideo(); dispatchEvent(new CustomEvent('updateui')); })()`);
  await until(async () => !(await state(phone)).paused, 'the video to play');
};

phoneTest('YouTube\'s own player does everything with fingers that it should', async (phone) => {
  let changed = 0;
  const check = async (what: string, run: () => Promise<unknown>) => {
    const problem = await run().then(() => undefined, (error: Error) => error);
    if (problem) changed += 1;
    console.log(`${problem ? 'CHANGED  ' : 'as before'}  ${what}${problem ? `: ${problem.message} ${JSON.stringify(await state(phone).catch(String))}` : ''}`);
    if (!NO_PHOTOS) console.log(`PHOTO ${what.replaceAll(/\W+/g, '-')} ${(await phone.photo()).toString('base64')}`);
  };
  await phone.page.evaluate(`void dispatchEvent(new CustomEvent('navigate', { detail: { href: '/watch?v=first000001' } }))`);
  await until(() => phone.video.evaluate(`Boolean(document.querySelector('#movie_player video') && document.querySelector('#movie_player').playVideo)`), 'the player', 30_000);
  await check('a video that was tapped starts by itself', () => until(async () => (await state(phone)).at > 0.3, 'it to start', 6000));
  await play(phone);
  const { x, y, width, height, dots } = await state(phone);
  const on = (across: number, down: number): Spot => ({ x: x + width * across, y: y + height * down });
  const near = async (time: number, what: string, most = 1.6) => until(async () => Math.abs((await state(phone)).at - time) < most, what, 4000);

  await check('the video begins at the very top of the page', async () => {
    const top = await phone.video.evaluate<number>(`document.querySelector('#movie_player video').getBoundingClientRect().top`);
    assert.ok(Math.abs(top) < 1, `at ${top}`);
  });
  await check('the lock screen pauses and plays it', async () => {
    await until(async () => /description=Video first000001, A channel/.test(await shell('dumpsys media_session')), 'its title');
    await press(phone, 'Pause');
    await until(async () => (await state(phone)).paused, 'it to pause');
    await press(phone, 'Play');
    await until(async () => !(await state(phone)).paused, 'it to go on');
  });
  await check('a double tap jumps ten seconds', async () => {
    await play(phone, 0);
    const right = on(0.35, 0);
    await shell(`input tap ${Math.round(right.x)} ${Math.round(right.y)}; input tap ${Math.round(right.x)} ${Math.round(right.y)}`);
    await until(async () => (await state(phone)).at > 9.5, 'the later time', 4000);
  });
  await check('sideways goes to another time', async () => {
    await play(phone, 1);
    // On a slow phone it has gone on for a while by now, and the film is short.
    await phone.video.evaluate(`(() => { const own = document.querySelector('#movie_player'); own.pauseVideo(); own.seekTo(1); })()`);
    await pause(1500);
    const { at } = await state(phone);
    await swipe(on(-0.25, 0), on(0.25, 0), 700);
    await near(at + 6, 'six seconds later', 1.2);
  });
  await check('two fingers go to the next chapter', async () => {
    if (NO_GLASS) return;
    await play(phone, 1);
    const fingers = [on(0.2, 0), on(0.35, 0)];
    await touch([fingers, [], fingers, []], 0.05);
    await near(5, 'the second chapter');
  });
  await check('swiped down it is small, and a tap brings it back', async () => {
    await play(phone);
    await swipe(on(-0.25, 0), { x: on(-0.25, 0).x, y: y + height * 3 });
    await until(() => phone.page.evaluate('!document.hidden'), 'the page below');
    await pause(700);
    if (!NO_PHOTOS) console.log(`PHOTO small ${(await phone.photo()).toString('base64')}`);
    assert.equal((await state(phone)).paused, false);
    await phone.tapText('Video first000001');
    await until(() => phone.page.evaluate('document.hidden'), 'the video to be large');
    await pause(700);
  });
  await check('a swipe up fills the display, two fingers apart leave no bars, and a swipe down leaves it', async () => {
    if (NO_TURNING) return;
    await play(phone);
    await swipe(on(0.1, 0.35), on(0.1, -0.35));
    await until(async () => (await state(phone)).full, 'full screen');
    await pause(1500);
    const [short, long] = await displaySize();
    if (!NO_PHOTOS) console.log(`PHOTO filled ${(await phone.photo()).toString('base64')}`);
    if (!NO_GLASS) {
      const at = (share: number) => ({ x: long * share, y: short * 0.45 });
      await touch([...[0, 0.03, 0.06, 0.09, 0.12, 0.15].map((more) => [at(0.4 - more), at(0.6 + more)]), []]);
      await until(async () => (await state(phone)).fit === 'cover', 'no bars', 4000);
    }
    await swipe({ x: long * 0.4, y: short * 0.3 }, { x: long * 0.4, y: short * 0.85 });
    await until(async () => !(await state(phone)).full, 'the page');
    await pause(2000);
  });
  await check('pulled down on what is below, it fills the display upright', async () => {
    await play(phone);
    const below = { x: x + width * 0.3, y: y + height * 1.1 };
    await swipe(below, { x: below.x, y: below.y + height * 2.2 }, 300);
    await until(async () => (await state(phone)).full, 'full screen');
    await pause(1200);
    const { y: middle, fit } = await state(phone);
    assert.equal(fit, 'contain', 'all of the video, though it fills every edge sideways');
    const [, tall] = await displaySize();
    assert.ok(Math.abs(middle - tall / 2) < 40, `its middle is at ${middle} of ${tall}`);
    if (!NO_PHOTOS) console.log(`PHOTO upright ${(await phone.photo()).toString('base64')}`);
    await phone.key('BACK');
    await until(async () => !(await state(phone)).full, 'the page');
    await pause(800);
  });
  await check('holding plays at double speed', async () => {
    await play(phone);
    const spot = on(0.3, 0);
    const held = shell(`input swipe ${[spot.x, spot.y, spot.x, spot.y, 2500].map(Math.round).join(' ')}`);
    await until(async () => (await state(phone)).speed === 2, 'double speed', 2400).finally(() => held);
  });
  await check('it goes on after the home button and with the phone locked', async () => {
    await play(phone);
    for (const key of FLOATS ? ['HOME', 'SLEEP'] : ['SLEEP']) {
      await phone.key(key);
      await pause(4000);
      const { paused, hidden } = await state(phone);
      assert.deepEqual({ key, paused, hidden }, { key, paused: false, hidden: false });
    }
    await shell('input keyevent KEYCODE_WAKEUP; wm dismiss-keyguard');
    await phone.open();
  });
  console.log(`dots ${dots}, ${await shell('cat /data/data/io.github.gmwester.swaydown.test/files/diary.txt')}`);
  assert.equal(changed, 0, `${changed} things are not as they should be`);
}, { site, minutes: 6 });
