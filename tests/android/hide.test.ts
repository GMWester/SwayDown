// Pointing at something on YouTube to hide it for good.

import assert from 'node:assert/strict';
import { press, settings } from './downloading.ts';
import { large } from './fingers.ts';
import { swipe, tapAt } from './glass.ts';
import { html, pause, phoneTest, until, type Phone } from './harness.ts';
import { site as videos, watch } from './player.ts';

const SHELF = '<div id="shelf" style="height: 120px; background: #ccc">A shelf</div>';
const site = () => html(`<h1>Start</h1>${SHELF}<p><a id="link" href="/@channel" style="display: block; height: 80px">A channel</a></p>`, '<meta name="viewport" content="width=device-width">');

/** The middle of something on the page, in dots of the display. The code says what. */
const place = (phone: Phone, what: string) =>
  phone.page.evaluate<{ x: number; y: number }>(`(() => { const box = ${what}.getBoundingClientRect(); return { x: (mozInnerScreenX + box.x + box.width / 2) * devicePixelRatio, y: (mozInnerScreenY + box.y + box.height / 2) * devicePixelRatio }; })()`);
const button = (words: string) => `[...document.querySelector('sway-picker').shadowRoot.querySelectorAll('button')].find((one) => one.textContent === '${words}')`;
async function choose(phone: Phone, words: string): Promise<void> {
  await until(() => phone.page.evaluate(`Boolean(document.querySelector('sway-picker') && ${button(words)})`), `"${words}" on the page`);
  await pause(300);
  await tapAt(await place(phone, button(words)));
}
const isThere = (phone: Phone, what = '#shelf') => phone.page.evaluate<boolean>(`document.querySelector('${what}').getClientRects().length > 0`);

phoneTest('what somebody points at is gone for good, until they want it back', async (phone) => {
  await settings(phone);
  await press(phone, 'Hide something on the page');
  await until(() => phone.page.evaluate(`Boolean(document.querySelector('sway-picker'))`), 'the page to ask what');
  // The window has made room for it.
  await pause(600);
  await tapAt(await place(phone, `document.querySelector('#shelf')`));
  await phone.keep('hide');
  await choose(phone, 'Hide');
  await until(async () => !(await isThere(phone)), 'the shelf to go');
  await choose(phone, 'Done');

  await phone.restart();
  await until(() => phone.page.evaluate(`Boolean(document.querySelector('#shelf'))`), 'the page');
  assert.equal(await isThere(phone), false, 'still hidden after a new start');

  await settings(phone);
  await press(phone, 'Show again');
  await until(() => isThere(phone), 'the shelf to be back');
}, { site, minutes: 2 });

phoneTest('a finger that rests on the video gets nothing in its way', async (phone) => {
  await watch(phone, '/watch?v=first&loop');
  const { x, y } = await large(phone);
  await swipe({ x: x * 0.5, y }, { x: x * 0.5, y }, 1500);
  await pause(800);
  assert.doesNotMatch(await phone.screen(), /Hide this/);
}, { site: videos });

phoneTest('a long press offers it, too', async (phone) => {
  const link = await place(phone, `document.querySelector('#link')`);
  await swipe(link, link, 900);
  await phone.tapText('Hide this');
  await choose(phone, 'Hide');
  await until(async () => !(await isThere(phone, '#link')), 'the link to go');
  await choose(phone, 'Undo');
  await until(() => isThere(phone, '#link'), 'the link to be back');
}, { site });
