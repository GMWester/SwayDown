// Downloads while nobody touches the phone for a long time.

import assert from 'node:assert/strict';
import { noted, press, saved, server, service, site, songs } from './downloading.ts';
import { API, PACKAGE, pause, phoneTest, shell, until } from './harness.ts';

phoneTest('a playlist goes on to its end with the phone locked and in deep sleep, and the notification says so', async (phone) => {
  await songs(phone, 9);
  for (const file of ['picture.mp4', 'sound-es.webm']) server.moods.set(file, 'slow');
  await press(phone, 'Download 9 videos');
  await noted(/9 videos on their way[\s\S]*\d+.* of \d+/);
  await phone.key('SLEEP');
  await shell('dumpsys battery unplug; dumpsys deviceidle enable; dumpsys deviceidle force-idle deep');
  try {
    await pause(6000);
    assert.equal((await shell('dumpsys deviceidle get deep')).trim(), 'IDLE');
    assert.ok(await service(), 'they are still on their way');
    // The test's internet comes in through the cable, which Android never shuts off. This is what it does to the rest.
    const uid = (await shell(`dumpsys package ${PACKAGE} | grep -m1 -oE '(userId|appId)=[0-9]+'`)).replace(/\D/g, '');
    const net = (await shell(`dumpsys netpolicy | grep -E 'UID=${uid} ' || true`)).trim();
    console.log(net);
    if (API >= 33) assert.match(net, /effective=NONE/, 'Android leaves it the internet in deep sleep');
    await until(async () => (await saved()).length === 9, 'all nine files', 90_000);
    await noted(/9 videos saved on this phone/);
    assert.equal((await shell('dumpsys deviceidle get deep')).trim(), 'IDLE');
    assert.equal(await service(), false);
  } finally {
    server.moods.clear();
    await shell('dumpsys deviceidle unforce; dumpsys battery reset');
  }
}, { site, minutes: 4 });

phoneTest('afterwards the app opens as always', async (phone) => {
  assert.equal(await phone.page.evaluate('document.readyState'), 'complete');
}, { site });
