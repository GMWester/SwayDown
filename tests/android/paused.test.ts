// An experiment: what is to be seen of a video's page after the app was left, with and without the cure.

import { shrink } from './fingers.ts';
import { FLOATS, PACKAGE, pause, phoneTest, shell } from './harness.ts';
import { site, watch } from './player.ts';

const attempt = async (what: string) => (await shell(`dumpsys activity ${PACKAGE}/io.github.gmwester.swaydown.MainActivity try ${what} | grep Tried`)).trim();

phoneTest('what comes back', async (phone) => {
  await watch(phone, '/watch?v=one&loop');
  for (const size of ['large', 'small']) {
    if (size === 'small') await shrink(phone);
    for (const cure of ['without', 'with']) {
      for (const playing of [true, false]) {
        for (const way of FLOATS ? ['home', 'float'] : ['home']) {
          if (playing || way === 'float') await phone.video.evaluate('void video.play()');
          else await phone.video.evaluate('video.pause()');
          await attempt(cure);
          await pause(1200);
          if (way === 'home' && playing) {
            // Somebody opens the switches, and nothing floats then.
            await shell(`am start -n ${PACKAGE}/io.github.gmwester.swaydown.DetailsActivity`);
          } else await phone.key('HOME');
          await pause(2000);
          if (!playing) await phone.video.evaluate('video.pause()');
          await phone.open();
          const soon = await attempt('soon').catch(String);
          await pause(2000);
          const state = await phone.video.evaluate<string>('[video.paused, document.hidden, seen.length].join()');
          console.log(`RESULT ${size} ${cure} ${playing ? 'playing' : 'paused'} ${way}: ${soon} | ${await attempt('later').catch(String)} | ${state}`);
          if (size === 'large' && playing) console.log(`PHOTO ${cure}-${way} ${(await phone.photo()).toString('base64')}`);
        }
      }
    }
  }
}, { site, minutes: 6 });
