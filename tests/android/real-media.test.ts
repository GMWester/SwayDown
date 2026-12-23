// Temporary: why the engine sometimes does not tell the app what plays.
import { pause, phoneTest, shell, PACKAGE } from './harness.ts';
import { playing, site, watch } from './player.ts';

for (let round = 0; round < 5; round += 1) {
  phoneTest(`round ${round}`, async (phone) => {
    await watch(phone, '/watch?v=first&loop');
    await pause(2500);
    const diary = await shell(`cat /data/data/${PACKAGE}/files/diary.txt`);
    console.log(`ROUND ${round} ${/ {2}Playing/.test(diary) ? 'told' : 'NOT TOLD'} ${JSON.stringify(await playing(phone))}`);
    const lines = (await shell('logcat -d')).split('\n').filter((line) => /MediaControl|MediaSession|Autoplay|AudioChannel|Displayed/.test(line)).map((line) => line.slice(6, 230));
    console.log(lines.slice(0, 70).join('\n'));
  }, { site, minutes: 2 });
}
