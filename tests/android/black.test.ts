// Only for finding out: a paused video that floated comes back black now and then. Which way to wake it is right?

import { OWN } from './downloading.ts';
import { pause, phoneTest, shell } from './harness.ts';
import { site, watch } from './player.ts';

phoneTest('ways to wake a page', async (phone) => {
  await watch(phone, '/watch?v=one&loop');
  for (const cure of ['none', 'both', 'slowly', 'sleep', 'here']) {
    await shell(`echo ${cure} > ${OWN}/cure.txt; chmod 666 ${OWN}/cure.txt; restorecon ${OWN}/cure.txt`);
    for (let round = 0; round < 6; round += 1) {
      await phone.video.evaluate('void video.play()');
      await pause(900);
      // In the very moment the app is left, which lets it float all the same.
      await Promise.all([phone.video.evaluate('video.pause()'), phone.key('HOME')]);
      await pause(2200);
      await phone.open();
      await pause(4000);
    }
  }
  console.log(`BLACK\n${(await shell(`grep -E 'Cure|floats|display' ${OWN}/diary.txt`)).trim()}`);
}, { site, minutes: 8 });
