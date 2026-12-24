// An experiment: what brings the picture of a paused video back after the app was left.

import { large, shrink, small } from './fingers.ts';
import { PACKAGE, pause, phoneTest, shell, type Phone } from './harness.ts';
import { readPng } from '../packaging/picture.ts';
import { site, watch } from './player.ts';

const attempt = async (what: string) => (await shell(`dumpsys activity ${PACKAGE}/io.github.gmwester.swaydown.MainActivity try ${what} | grep Tried`)).trim();
async function seen(phone: Phone, state: string): Promise<string> {
  const spot = state === 'small' ? await small(phone).then((one) => ({ ...one, x: one.x - one.width * 0.3 })) : await large(phone).then(({ x, y }) => ({ x: x * 0.5, y }));
  const [red, green, blue] = readPng(await phone.photo()).at(Math.round(spot.x), Math.round(spot.y));
  return Math.abs(green - 159) < 14 && red < 20 ? 'VIDEO' : `${red},${green},${blue}`;
}

phoneTest('what brings a paused video back', async (phone) => {
  await watch(phone, '/watch?v=one&loop');
  for (const state of ['large', 'floating', 'small']) {
    if (state === 'small') await shrink(phone);
    for (const what of ['nothing', 'show', 'nudge', 'blink', 'wake']) {
      if (state === 'floating') await phone.video.evaluate('void video.play()');
      else await phone.video.evaluate('video.pause()');
      await pause(1200);
      await phone.key('HOME');
      await pause(2000);
      await phone.video.evaluate('video.pause()');
      const away = await attempt('state').catch(String);
      await phone.open();
      await pause(1500);
      const before = await seen(phone, state);
      const said = await attempt(what).catch(String);
      await pause(1200);
      const after = await seen(phone, state);
      console.log(`RESULT ${state} ${what}: ${before} -> ${after} | away: ${away} | ${said} | ${await attempt('state').catch(String)}`);
      // Whatever it takes, so that the next round begins with a picture.
      await phone.video.evaluate('void video.play()');
      await pause(700);
    }
  }
}, { site, minutes: 6 });
