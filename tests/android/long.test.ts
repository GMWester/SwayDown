// Half an hour in a pocket. Only runs when it is asked for by name.

import assert from 'node:assert/strict';
import { PACKAGE, pause, phoneTest, shell } from './harness.ts';
import { playing, press, site, watch } from './player.ts';

const MINUTES = Number(process.env['LONG_MINUTES'] ?? 30);
// Five videos of twelve seconds, each often enough to fill a fifth of the time.
const times = Math.ceil((MINUTES * 60) / 5 / 12);

phoneTest(`${MINUTES} minutes with the phone locked and Android asleep, five videos after one another`, async (phone) => {
  await watch(phone, `/watch?v=5&next=4&times=${times}`);
  await phone.key('SLEEP');
  // The deep sleep a phone falls into when it has not been touched or moved for a long time.
  await shell('dumpsys battery unplug; dumpsys deviceidle enable; dumpsys deviceidle force-idle deep');
  const sleep = async () => (await shell('dumpsys deviceidle get deep')).trim();
  assert.equal(await sleep(), 'IDLE');
  try {
    await phone.video.evaluate('(gap = 0, played = 0)');
    const started = Date.now();
    // Nobody asks the phone anything in between: that could wake it.
    await pause(MINUTES * 60_000 - 30_000);
    const seconds = (Date.now() - started) / 1000;
    const { played, seen, video, paused } = await playing(phone);
    const gap = await phone.video.evaluate<number>('gap');
    console.log(`${played.toFixed(0)} of ${seconds.toFixed(0)} seconds played, longest gap ${gap.toFixed(1)} s, at video ${video}, Android ${await sleep()}`);
    assert.equal(await sleep(), 'IDLE', 'asleep until the end');
    assert.ok(!paused && Number(video) <= 1 + Math.ceil(5 * (30 / (MINUTES * 60))), `still at ${video}`);
    assert.ok(gap < 5, `nothing went on for ${gap} s`);
    assert.ok(played > seconds * 0.95);
    assert.deepEqual(seen, []);
  } finally {
    await shell('dumpsys deviceidle unforce; dumpsys battery reset');
  }
}, { site, radio: true, minutes: MINUTES + 5 });

phoneTest('ten minutes after a pause it lets the phone rest', async (phone) => {
  await watch(phone, '/watch?v=first&loop');
  await phone.key('SLEEP');
  await press(phone, 'Pause');
  const service = async () => /ServiceRecord.*PlaybackService/.test(await shell(`dumpsys activity services ${PACKAGE}`));
  await pause(9 * 60_000);
  assert.ok(await service(), 'until then the video can go on from the lock screen');
  await pause(2 * 60_000);
  assert.equal(await service(), false);
  assert.equal(await phone.video.evaluate('document.hidden'), true);
}, { site, minutes: 13 });
