// A look at the real YouTube in the finished app. Only runs when it is asked for by name, and says
// what it found instead of judging: YouTube shows machines in data centres other things than people.

import { mkdirSync, writeFileSync } from 'node:fs';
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

phoneTest('the real YouTube', async (phone) => {
  const step = async (name: string, run: () => Promise<unknown>, code = PAGE, part?: 'page' | 'video', time?: number) => {
    await run().catch((error: Error) => console.log(`STEP ${name}: ${error.message}`));
    await look(phone, name, code, part, time);
  };
  // Small enough to print into the log.
  await shell('wm size 540x1170; wm density 210');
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
  await step('large-again', () => shell('input tap 200 1050'), PAGE, 'video', 2500);
  await step('halfway', () => swipe(150, 520, 2600), PAGE, 'video', 0);
  await step('pulled', () => swipe(420, 900), '[Boolean(document.fullscreenElement), innerWidth, innerHeight]', 'video', 2500);
  await step('back', () => shell('input keyevent KEYCODE_BACK; sleep 1; input keyevent KEYCODE_BACK'));
  // Without an account this leads to Google's sign-in page.
  await step('subscriptions', () => phone.page.touch('.pivot-subs'));
  console.log(`DIARY\n${await shell(`cat /data/data/${PACKAGE}/files/diary.txt`)}`);
  console.log((await shell('logcat -d')).split('\n').filter((line) => /[IWE] Gecko|ANR|not responding|START u0/.test(line)).slice(-40).join('\n'));
  await shell('wm size reset; wm density reset');
}, { real: true, minutes: 8 });
