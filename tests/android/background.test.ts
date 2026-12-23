import assert from 'node:assert/strict';
import { pause, phoneTest, shell, until } from './harness.ts';
import { player, playing, progress, watch } from './player.ts';

const asleep = async () => /mWakefulness=(Asleep|Dozing)/.test(await shell('dumpsys power | grep mWakefulness='));

phoneTest('a video goes on after the home button and with the phone locked, and the page notices nothing', async (phone) => {
  await watch(phone, '/watch?v=first&loop');
  for (const key of ['HOME', 'SLEEP']) {
    await phone.key(key);
    await pause(1500);
    assert.ok((await progress(phone)) >= 3, `after ${key}`);
  }
  assert.ok(await asleep());
  assert.deepEqual((await playing(phone)).seen, []);
  assert.deepEqual(await phone.page.evaluate('[document.hidden, document.visibilityState, document.hasFocus()]'), [false, 'visible', true]);
}, { site: player });

phoneTest('the next videos start with the phone locked', async (phone) => {
  await watch(phone, '/watch?v=first&next=second');
  await phone.key('SLEEP');
  await until(async () => (await playing(phone)).video === 'last', 'the third video', 50_000);
  assert.ok((await progress(phone)) >= 3);
  assert.deepEqual(phone.requests.filter(({ url }) => url.pathname === '/wide.webm').map(({ url }) => url.search).filter((one, index, all) => all.indexOf(one) === index), ['', '?first', '?second', '?last']);
}, { site: player });

phoneTest('back in the app the picture moves again', async (phone) => {
  await watch(phone, '/watch?v=first&loop');
  await phone.key('HOME');
  await phone.key('SLEEP');
  await pause(3000);
  await phone.key('WAKEUP');
  await shell('wm dismiss-keyguard');
  await phone.open();
  await pause(1000);
  const before = await phone.photo();
  await pause(1000);
  assert.ok(!before.equals(await phone.photo()));
  assert.deepEqual((await playing(phone)).seen, []);
}, { site: player });

phoneTest('with that switched off the video stops when the app is left', async (phone) => {
  await phone.flick('Keep playing');
  await watch(phone, '/watch?v=first&loop');
  await phone.key('HOME');
  await until(async () => (await playing(phone)).paused, 'the video to stop');
}, { site: player });
