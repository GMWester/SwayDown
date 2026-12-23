// A look at the real YouTube in the finished app. Only runs when it is asked for by name, and says
// what it found instead of judging: YouTube shows machines in data centres other things than people.

import { mkdirSync, writeFileSync } from 'node:fs';
import { PACKAGE, pause, phoneTest, shell, type Phone } from './harness.ts';

mkdirSync('build/photos', { recursive: true });

/** Goes there without waiting for the page to be complete, which YouTube's never quite are. */
const go = (phone: Phone, address: string) => phone.page.evaluate(`void (location.href = ${JSON.stringify(address)})`);

async function look(phone: Phone, name: string, code: string): Promise<void> {
  await pause(9000);
  const photo = await phone.photo();
  writeFileSync(`build/photos/${name}.png`, photo);
  const found = await phone.page.evaluate(code).catch((error: Error) => error.message);
  console.log(`LOOK ${name} ${JSON.stringify(found)}`);
  console.log(`PHOTO ${name} ${photo.toString('base64')}`);
}

phoneTest('the real YouTube', async (phone) => {
  // Small enough to print into the log.
  await shell('wm size 540x1170; wm density 210');
  const page = '[location.href, document.title, innerWidth, innerHeight, document.body.innerText.slice(0, 300)]';
  await look(phone, 'start', page);
  // Where Europe is asked about cookies first.
  await phone.page.evaluate(`[...document.querySelectorAll('button')].find((one) => /reject all|accept all/i.test(one.textContent + one.ariaLabel))?.click()`);
  await look(phone, 'home', page);
  await go(phone, '/results?search_query=big+buck+bunny');
  await look(phone, 'search', `[...document.querySelectorAll('a[href*="/watch"]')].length`);
  await go(phone, '/watch?v=aqz-KE-bpKQ');
  await look(phone, 'watch', `(() => { const video = document.querySelector('video'); return [document.title, video && [video.currentTime, video.paused, video.videoWidth, video.videoHeight, video.error?.code], typeof ytInitialPlayerResponse === 'object' && [Object.keys(ytInitialPlayerResponse), ytInitialPlayerResponse.playabilityStatus?.status, ytInitialPlayerResponse.playabilityStatus?.reason]]; })()`);
  await go(phone, 'https://accounts.google.com/ServiceLogin?service=youtube&continue=https%3A%2F%2Fm.youtube.com%2F');
  await look(phone, 'sign-in', '[location.hostname, document.title, document.body.innerText.slice(0, 400)]');
  console.log(`DIARY\n${await shell(`cat /data/data/${PACKAGE}/files/diary.txt`)}`);
  await shell('wm size reset; wm density reset');
}, { real: true, minutes: 5 });
