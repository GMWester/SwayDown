// A look at the real YouTube in the finished app. Only runs when it is asked for by name, and says
// what it found instead of judging: YouTube shows machines in data centres other things than people.

import { mkdirSync, writeFileSync } from 'node:fs';
import { PACKAGE, pause, phoneTest, shell, type Phone } from './harness.ts';

mkdirSync('build/photos', { recursive: true });

async function look(phone: Phone, name: string, code: string): Promise<void> {
  await pause(9000);
  const photo = await phone.photo();
  writeFileSync(`build/photos/${name}.png`, photo);
  const found = await phone.page.evaluate(code).catch((error: Error) => error.message);
  console.log(`LOOK ${name} ${JSON.stringify(found)}`);
  console.log(`PHOTO ${name} ${photo.toString('base64')}`);
}

const PAGE = '[location.href, document.title, innerWidth, innerHeight, document.body.innerText.slice(0, 300)]';

phoneTest('the real YouTube', async (phone) => {
  const step = async (name: string, run: () => Promise<unknown>, code = PAGE) => {
    await run().catch((error: Error) => console.log(`STEP ${name}: ${error.message}`));
    await look(phone, name, code);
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
  await step('watch', () => phone.page.touch('ytm-search a[href*="/watch"], a[href*="/watch"]'), `(() => { const video = document.querySelector('video'); return [location.href, document.title, video && [video.currentTime, video.paused, video.videoWidth, video.videoHeight, video.error?.code], document.body.innerText.slice(0, 200)]; })()`);
  await step('back', () => phone.key('BACK'));
  // Without an account this leads to Google's sign-in page.
  await step('subscriptions', () => phone.page.touch('.pivot-subs'));
  console.log(`DIARY\n${await shell(`cat /data/data/${PACKAGE}/files/diary.txt`)}`);
  console.log((await shell('logcat -d')).split('\n').filter((line) => /[IWE] Gecko|ANR|not responding|START u0/.test(line)).slice(-40).join('\n'));
  await shell('wm size reset; wm density reset');
}, { real: true, minutes: 8 });
