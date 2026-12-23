// Temporary: why the engine sometimes does not tell the app what plays, and what makes it.
import { pause, phoneTest, shell, PACKAGE } from './harness.ts';
import { media, player, playing, watch } from './player.ts';
import { html } from './harness.ts';
import type { Answer, Request } from '../stand-in/internet.ts';

const site = (request: Request): Answer => {
  const file = media(request);
  return file ? { ...file, after: 700 } : (player(request) ?? html('<h1>Start</h1>'));
};
const told = async () => / {2}Playing/.test(await shell(`cat /data/data/${PACKAGE}/files/diary.txt`));

for (const [name, nudge] of Object.entries({
  muted: 'void (video.muted = true, video.muted = false)',
  'muted, a moment later': 'new Promise((done) => { video.muted = true; setTimeout(() => { video.muted = false; done(0); }, 60); })',
  volume: 'void (video.volume = 0.5, video.volume = 1)',
  rate: 'void (video.playbackRate = 1.01, video.playbackRate = 1)',
  seek: 'void (video.currentTime = video.currentTime)',
  'pause and play': 'void (video.pause(), video.play())',
})) {
  phoneTest(`nudge ${name}`, async (phone) => {
    await watch(phone, '/watch?v=first&loop');
    await pause(1500);
    const before = await told();
    await phone.video.evaluate(nudge);
    await pause(1500);
    console.log(`NUDGE ${name}: before ${before ? 'told' : 'NOT TOLD'}, after ${(await told()) ? 'told' : 'NOT TOLD'} ${JSON.stringify(await playing(phone))}`);
  }, { site, minutes: 2 });
}
