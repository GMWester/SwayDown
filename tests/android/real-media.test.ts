// Temporary: why the engine sometimes does not tell the app what plays, and what makes it.
import { pause, phoneTest, shell, PACKAGE } from './harness.ts';
import { site, watch } from './player.ts';

const told = async () => / {2}Playing/.test(await shell(`cat /data/data/${PACKAGE}/files/diary.txt`));
const log = async () => (await shell('logcat -d')).split('\n').filter((line) => /MediaControl HTMLMediaElement|Document activity|Controller=.*(activated|Activate|Create controller)/.test(line)).map((line) => line.slice(12, 210));
const nudges = Object.entries({
  muted: 'void (video.muted = true, video.muted = false)',
  volume: 'void (video.volume = 0.5, video.volume = 1)',
  seek: 'void (video.currentTime = video.currentTime)',
  rate: 'void (video.playbackRate = 1.01, video.playbackRate = 1)',
  'muted, a moment later': 'new Promise((done) => { video.muted = true; setTimeout(() => { video.muted = false; done(0); }, 60); })',
  'pause and play': 'void (video.pause(), video.play())',
});

for (let round = 0; round < 16; round += 1) {
  phoneTest(`round ${round}`, async (phone) => {
    await watch(phone, '/watch?v=first&loop');
    await pause(900);
    if (await told()) return void console.log(`ROUND ${round} told`);
    console.log(`ROUND ${round} NOT TOLD`);
    for (let tries = nudges.length; tries > 0; tries -= 1) {
      const [name, code] = nudges[0]!;
      nudges.push(nudges.shift()!);
      await phone.video.evaluate(code);
      await pause(900);
      const works = await told();
      console.log(`NUDGE ${name}: ${works ? 'works' : 'does nothing'}`);
      if (works) break;
    }
    if (round < 6) console.log((await log()).join('\n'));
  }, { site, minutes: 2 });
}
