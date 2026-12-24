// The themes: on both of YouTube's pages from their first moment, and on everything around them.

import assert from 'node:assert/strict';
import { press, settings } from './downloading.ts';
import { shrink } from './fingers.ts';
import { html, insist, NO_PHOTOS, PACKAGE, pause, phoneTest, shell, until, type Phone } from './harness.ts';
import { player, watch } from './player.ts';
import { readPng } from '../packaging/picture.ts';
import type { Request } from '../stand-in/internet.ts';

/** YouTube's page as far as colour goes, with the real names. */
const [PAGE, BOX, TEXT, LINK] = ['--t3e41d7b17b187f69', '--t518e925f61bdcb91', '--tffc2fd3a644f6275', '--t2d807bb79e75606d'];
const COLORS = `<style>:root{${PAGE}:#fff;${BOX}:#fff;${TEXT}:#0f0f0f;${LINK}:#065fd4} body{background:var(${PAGE})!important;color:var(${TEXT})} #box{background:var(${BOX})} a{color:var(${LINK})}</style>
  <script>window.first = getComputedStyle(document.documentElement).getPropertyValue('${PAGE}').trim()</script>`;
const site = (request: Request) => {
  const page = player(request);
  if (page && typeof page.body === 'string') return { ...page, body: page.body.replace('</h1>', `</h1>${COLORS}<div id="box">Box</div>`) };
  return page ?? html('<h1>Start</h1><div id="box">Box</div><p><a href="/@channel">Link</a></p>', `<meta name="viewport" content="width=device-width">${COLORS}`);
};

const colors = (phone: Phone, part: 'page' | 'video' = 'page') =>
  phone[part].evaluate<{ first: string; page: string; box: string; text: string; link: string; dark: boolean }>(`(() => {
    const of = (selector, what) => getComputedStyle(document.querySelector(selector))[what];
    return { first, page: of('body', 'backgroundColor'), box: of('#box', 'backgroundColor'), text: of('body', 'color'), link: of('a', 'color'), dark: matchMedia('(prefers-color-scheme: dark)').matches };
  })()`);
const looks = (phone: Phone, wanted: object, part: 'page' | 'video' = 'page') =>
  until(async () => {
    const now = await colors(phone, part);
    return Object.entries(wanted).every(([key, value]) => now[key as keyof typeof now] === value) || Promise.reject(new Error(JSON.stringify(now)));
  }, `the ${part} to look like ${JSON.stringify(wanted)}`);

const BLACK = { page: 'rgb(0, 0, 0)', box: 'rgb(18, 18, 18)', text: 'rgb(241, 241, 241)', link: 'rgb(62, 166, 255)', dark: true };
const PLAIN = { page: 'rgb(255, 255, 255)', box: 'rgb(255, 255, 255)', text: 'rgb(15, 15, 15)', link: 'rgb(6, 95, 212)', dark: false };

/** Picks a theme in the settings of SwayDown's window. */
async function pick(phone: Phone, name: string): Promise<void> {
  await settings(phone);
  await press(phone, name);
}
/** The colour of the display at a place, given in shares of it. */
async function at(phone: Phone, x: number, y: number): Promise<string> {
  const photo = readPng(await phone.photo());
  return photo.at(Math.round(photo.width * x), Math.round(photo.height * y)).join(' ');
}

phoneTest('a theme is on both pages from their first moment, and on everything around them', async (phone) => {
  await looks(phone, PLAIN);
  await pick(phone, 'Black');
  await looks(phone, BLACK);
  // The window itself wears it, too.
  await until(async () => (await phone.window.evaluate(`getComputedStyle(document.documentElement).getPropertyValue('--ground')`)) === '#121212', 'the window in black');
  await phone.keep('theme-black-window');
  await phone.key('BACK');

  await watch(phone, '/watch?v=one&loop');
  await looks(phone, { ...BLACK, first: '#000000' }, 'video');
  await phone.keep('theme-black-video');
  await shrink(phone);
  if (!NO_PHOTOS) await until(async () => (await at(phone, 0.5, 0.5)) === '0 0 0', 'black in the middle of the display');
  await phone.keep('theme-black-small');

  await phone.restart();
  await looks(phone, { ...BLACK, first: '#000000' });

  // Without internet, SwayDown's own list is there.
  phone.internet.stop();
  await shell(`am force-stop ${PACKAGE}`);
  await phone.open();
  await until(async () => /YouTube can't be reached/.test(await phone.screen()), 'the message', 60_000);
  if (!NO_PHOTOS) assert.equal(await at(phone, 0.05, 0.6), '0 0 0');
}, { site, minutes: 3 });

phoneTest('own colours change everything at once, and "Same as YouTube" takes them off again', async (phone) => {
  await pick(phone, 'Your own colours');
  // Android has no picker for colours, so the window has sliders. The page follows while one is moved.
  await insist(() => press(phone, 'Background'), () => phone.window.evaluate<boolean>(`document.querySelectorAll('.slider input').length >= 3`), 'the sliders');
  await phone.window.evaluate(`(() => {
    const [, , brightness] = document.querySelectorAll('.slider input');
    brightness.value = 90;
    brightness.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await looks(phone, { page: 'rgb(230, 230, 230)', dark: false });
  await phone.keep('theme-own-window');

  // What has been on a page from its beginning goes as well, and it is gone on the page before, too, which the
  // engine had kept for going back to. Android writes down what was picked in a moment, but not at once.
  await pause(1000);
  await phone.restart();
  await looks(phone, { page: 'rgb(230, 230, 230)', first: '#e6e6e6' });
  await phone.page.open('/another');
  await looks(phone, { page: 'rgb(230, 230, 230)' });
  await pick(phone, 'Same as YouTube');
  await looks(phone, PLAIN);
  await until(async () => !(await phone.window.evaluate(`document.documentElement.classList.contains('themed')`)), 'the window to be plain');
  await phone.key('BACK');
  await until(async () => /window for downloads closed/.test(await shell(`dumpsys activity ${PACKAGE}/io.github.gmwester.swaydown.MainActivity`)), 'the window to close');
  await phone.key('BACK');
  await until(() => phone.page.evaluate(`location.pathname === '/'`), 'the page before');
  await looks(phone, PLAIN);
}, { site, minutes: 2.5 });
