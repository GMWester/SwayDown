import assert from 'node:assert/strict';
import { edges } from './fingers.ts';
import { API, NO_PHOTOS, PACKAGE, pause, phoneTest, shell, until } from './harness.ts';
import { onlySound, playing, progress, site, watch } from './player.ts';

const asleep = async () => /mWakefulness=(Asleep|Dozing)/.test(await shell('dumpsys power | grep mWakefulness='));

phoneTest('a video goes on after the home button and with the phone locked, and the page notices nothing', async (phone) => {
  await watch(phone, '/watch?v=first&loop');
  for (const key of ['HOME', 'SLEEP']) {
    await phone.key(key);
    await pause(1500);
    assert.ok((await progress(phone)) >= 3, `after ${key}`);
  }
  assert.ok(await asleep());
  // It moves, but is it heard? Android silences apps in the background that it does not trust with sound.
  if (API >= 34) {
    const user = /uid:(\d+)/.exec(await shell(`pm list packages -U ${PACKAGE}`))?.[1];
    const sound = (await shell('dumpsys audio')).split('\n').filter((line) => line.includes('AudioPlaybackConfiguration') && line.includes(`:${user}/`) && line.includes('state:started'));
    assert.equal(sound.length, 1, sound.join('\n'));
    console.log(sound[0]);
    assert.doesNotMatch(sound[0]!, /restricted|appops/i);
  }
  assert.deepEqual((await playing(phone)).seen, []);
  assert.deepEqual(await phone.video.evaluate('[document.hidden, document.visibilityState, document.hasFocus()]'), [false, 'visible', true]);
}, { site });

phoneTest('the next videos start with the phone locked', async (phone) => {
  await watch(phone, '/watch?v=first&next=second');
  await phone.key('SLEEP');
  await until(async () => (await playing(phone)).video === 'last', 'the third video', 50_000);
  assert.ok((await progress(phone)) >= 3);
  assert.deepEqual(phone.requests.filter(({ url }) => url.pathname === '/wide.webm').map(({ url }) => url.search).filter((one, index, all) => all.indexOf(one) === index), ['?first', '?second', '?last']);
}, { site });

phoneTest('the next video also starts when it takes a while and brings a page of its own', async (phone) => {
  await watch(phone, '/watch?v=first&next=second&gap=12');
  await phone.key('SLEEP');
  await until(async () => (await playing(phone)).video === 'second' && (await playing(phone)).played > 0.5, 'the second video', 45_000);
  assert.ok((await progress(phone)) >= 3);
  // Without its place in the foreground Android would silence or end it sooner or later.
  assert.match(await shell(`dumpsys activity services ${PACKAGE}`), /PlaybackService[^]*isForeground=true/);
  assert.deepEqual((await playing(phone)).seen, []);
}, { site });

phoneTest('back in the app the picture moves again', async (phone) => {
  await watch(phone, '/watch?v=first&loop');
  // Several times, because it depends on what Android does first. As quick as a hand can be, and no quicker:
  // these phones are slow, and Android loses track of its windows when everything comes at once.
  for (const rest of [300, 1000, 2000]) {
    await phone.key('HOME');
    await pause(rest);
    await phone.key('SLEEP');
    await pause(3000);
    await phone.key('WAKEUP');
    await shell('wm dismiss-keyguard');
    await pause(1500);
    await phone.open();
    await pause(1000);
    const before = await phone.photo();
    await pause(1000);
    assert.ok(!before.equals(await phone.photo()));
    await until(async () => {
      const { left, right, top, bottom, height } = await edges(phone);
      const asBefore = Math.abs(bottom - top - ((right - left) * 9) / 16) < 12 && bottom < height / 2;
      return asBefore || Promise.reject(new Error(`from ${left}, ${top} to ${right}, ${bottom}`));
    }, `the video to be as large as it was, after ${rest} ms`);
  }
  assert.deepEqual((await playing(phone)).seen, []);
}, { site, unless: NO_PHOTOS, minutes: 2.5 });

phoneTest('with that switched off the video stops when the app is left', async (phone) => {
  await phone.flick('Keep playing');
  await onlySound(phone);
  await watch(phone, '/watch?v=first&loop');
  await phone.key('HOME');
  await until(async () => (await playing(phone)).paused, 'the video to stop');
}, { site });
