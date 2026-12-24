// A look at the real YouTube in the finished app. Only runs when it is asked for by name, and says
// what it found instead of judging: YouTube shows machines in data centres other things than people.

import { mkdirSync, writeFileSync } from 'node:fs';
import { inside, MOVIES, press, saved, settings, share } from './downloading.ts';
import { PACKAGE, pause, phoneTest, shell, type Phone } from './harness.ts';

mkdirSync('build/photos', { recursive: true });

async function look(phone: Phone, name: string, code: string, part: 'page' | 'video' = 'page', time = 9000): Promise<void> {
  await pause(time);
  const photo = await phone.photo();
  writeFileSync(`build/photos/${name}.png`, photo);
  const found = await phone[part].evaluate(code).catch((error: Error) => error.message);
  console.log(`LOOK ${name} ${JSON.stringify(found)}`);
  console.log(`PHOTO ${name} ${photo.toString('base64')}`);
}

const PAGE = '[location.href, document.title, innerWidth, innerHeight, document.body.innerText.slice(0, 300)]';

/** Notes where in YouTube's data its own app is named. */
const RECORD = `(() => {
  window.told = [];
  const words = /youtube app|open app|get the app/i;
  const find = (value, path) => {
    if (typeof value === 'string') { if (words.test(value)) told.push(path + ' = ' + value.slice(0, 80)); }
    else if (value && typeof value === 'object') for (const key in value) if (told.length < 40) find(value[key], path + '.' + key);
  };
  const parse = JSON.parse;
  JSON.parse = function (...given) { const answer = Reflect.apply(parse, this, given); find(answer, ''); return answer; };
})()`;
/** What it noted, and what is to be seen of the app on the page. */
const SEEN = `[location.href, typeof told === 'undefined' ? 'loaded anew' : told, [...document.querySelectorAll('*')].filter((one) => !one.children.length && /youtube app|open app|get the app/i.test(one.textContent) && one.checkVisibility()).map((one) => { let up = one; const path = []; for (; up && up !== document.body; up = up.parentElement) path.push(up.tagName.toLowerCase() + (up.id ? '#' + up.id : '') + (typeof up.className === 'string' && up.className ? '.' + up.className.trim().split(/\\s+/).slice(0, 2).join('.') : '')); return one.textContent.slice(0, 60) + ' < ' + path.join(' < '); })]`;

phoneTest('the real YouTube', async (phone) => {
  const step = async (name: string, run: () => Promise<unknown>, code = PAGE, part?: 'page' | 'video', time?: number) => {
    await run().catch((error: Error) => console.log(`STEP ${name}: ${error.message}`));
    await look(phone, name, code, part, time);
  };
  // Small enough to print into the log.
  await shell('wm size 540x1170; wm density 210; settings put system user_rotation 1; sleep 1; settings put system user_rotation 0');
  await step('start', async () => {});
  // Where Europe is asked about cookies first.
  await step('home', () => phone.page.evaluate(`[...document.querySelectorAll('button')].find((one) => /reject all|accept all/i.test(one.textContent + one.ariaLabel))?.click()`));
  console.log(`BAR ${await phone.page.evaluate(`[...document.querySelectorAll('.pivot-bar-item-tab')].map((one) => one.innerText).join()`)}`);
  // The way a person does it.
  await step('search-open', () => phone.page.touch('[aria-label="Search YouTube"]'));
  await step('search', () => shell('input text "big%sbuck%sbunny"; input keyevent KEYCODE_ENTER'), `[location.href, document.querySelectorAll('a[href*="/watch"]').length]`);
  await step('watch', () => phone.page.touch('ytm-search a[href*="/watch"], a[href*="/watch"]'), `(() => { const video = document.querySelector('video'); return [location.href, document.title, video && [video.currentTime, video.paused, video.videoWidth, video.videoHeight, video.error?.code], document.body.innerText.slice(0, 200)]; })()`, 'video');
  // The video itself does not play for machines like this one, but it can be moved about.
  const swipe = (from: number, to: number, time = 300) => shell(`input swipe 200 ${from} 200 ${to} ${time}`);
  await step('small', () => swipe(150, 900), PAGE, 'page', 2000);
  // Halfway down, and the photo is taken before the finger is gone.
  await step('large-again', async () => {
    await phone.page.evaluate('scrollTo(0, 1e6)');
    await pause(500);
    await shell(`input tap 60 ${1170 - 63 - 63 - 42}`);
  }, PAGE, 'video', 2500);
  await step('halfway', async () => void swipe(150, 520, 4000), PAGE, 'video', 2500);
  await pause(3000);
  await step('pulled', () => swipe(500, 1000), '[Boolean(document.fullscreenElement), innerWidth, innerHeight]', 'video', 2500);
  await step('back', () => shell('input keyevent KEYCODE_BACK; sleep 1; input keyevent KEYCODE_BACK'));
  // What YouTube's page shows about its own app, and where its data has that from.
  await phone.page.evaluate(RECORD);
  await step('shorts', () => phone.page.touch('.pivot-shorts'), SEEN);
  await step('shorts-later', () => shell('input swipe 270 800 270 200 200; sleep 4; input swipe 270 800 270 200 200'), SEEN);
  await step('shorts-after-home', async () => {
    await phone.key('HOME');
    await pause(1500);
    await phone.open();
  }, SEEN, 'page', 4000);
  await phone.key('BACK');
  await pause(2000);
  // Without an account this leads to Google's sign-in page.
  await step('subscriptions', () => phone.page.touch('.pivot-subs'));
  console.log(`DIARY\n${await shell(`cat /data/data/${PACKAGE}/files/diary.txt`)}`);
  console.log((await shell('logcat -d')).split('\n').filter((line) => /[IWE] Gecko|ANR|not responding|START u0/.test(line)).slice(-40).join('\n'));
  await shell('wm size reset; wm density reset');
}, { real: true, minutes: 8 });

phoneTest('the real downloader asks the real YouTube', async (phone) => {
  await shell('wm size 540x1170; wm density 210');
  /** Waits until the window says one of these, and notes what it says then. */
  const wait = async (name: string, words: RegExp, seconds: number) => {
    let said = '';
    for (let left = seconds; left > 0 && !words.test(said); left -= 3) {
      await pause(3000);
      said = await phone.window.evaluate<string>('document.body.innerText').catch((problem: Error) => problem.message);
    }
    const photo = await phone.photo();
    console.log(`LOOK ${name} ${JSON.stringify(said)}\nPHOTO ${name} ${photo.toString('base64')}`);
    return said;
  };
  await share('https://www.youtube.com/watch?v=aqz-KE-bpKQ');
  const said = await wait('downloader', /Sound only|robot|account|again/, 150);
  // When YouTube wants a proof from machines like this one, that is the answer.
  if (/Sound only/.test(said)) {
    await press(phone, 'Sound only');
    await press(phone, 'Download');
    await wait('downloader-saved', /MB|robot|again/, 180);
    for (const file of await saved()) console.log(`SAVED ${file} ${(await inside(`${MOVIES}/${file}`)).join(', ')}`);
  }
  await shell('wm size reset; wm density reset');
}, { real: true, minutes: 8 });

phoneTest('the real YouTube in the themes', async (phone) => {
  await shell('wm size 540x1170; wm density 210');
  for (const theme of ['Black', 'Dark gray', 'Your own colours']) {
    const name = theme.toLowerCase().replaceAll(' ', '-');
    await settings(phone);
    await press(phone, theme);
    await look(phone, `${name}-window`, 'document.title', 'page', 1500);
    await phone.key('BACK');
    await phone.page.open('/results?search_query=big+buck+bunny');
    // YouTube's own light and dark gray, which should be nowhere any more.
    await look(phone, `${name}-search`, `(() => { const left = new Map(); for (const one of document.querySelectorAll('*')) { const { width, height } = one.getBoundingClientRect(); const color = getComputedStyle(one).backgroundColor; if (width > 60 && height > 20 && one.checkVisibility() && /^rgb\\((15, 15, 15|33, 33, 33|40, 40, 40|255, 255, 255|242, 242, 242)\\)$/.test(color)) left.set(one.localName + '.' + [...one.classList].slice(0, 2).join('.') + ' ' + color, 1); } return [getComputedStyle(document.body).backgroundColor, matchMedia('(prefers-color-scheme: dark)').matches, ...left.keys()]; })()`);
    await phone.page.touch('a[href*="/watch"]').catch((error: Error) => console.log(`STEP ${name}-watch: ${error.message}`));
    await look(phone, `${name}-watch`, 'getComputedStyle(document.body).backgroundColor', 'video');
    await phone.key('BACK');
    await look(phone, `${name}-small`, 'getComputedStyle(document.body).backgroundColor', 'page', 1500);
    await phone.tapText('Close', 5000).catch(() => {});
  }
  await shell('wm size reset; wm density reset');
}, { real: true, minutes: 8 });

