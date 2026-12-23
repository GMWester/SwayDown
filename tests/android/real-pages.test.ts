// Photos of what the app itself puts on the display, for looking at. Only runs when it is asked for by name.

import { PACKAGE, pause, phoneTest, shell, type Phone } from './harness.ts';
import { site, watch } from './player.ts';

const show = async (phone: Phone, name: string) => {
  await pause(2500);
  console.log(`PHOTO ${name} ${(await phone.photo()).toString('base64')}`);
};

phoneTest('what the app shows', async (phone) => {
  await watch(phone, '/watch?v=first&loop&next=second');
  // Only a phone with a code has a lock screen that stays.
  await shell('locksettings set-pin 1234');
  await phone.key('SLEEP');
  await pause(1500);
  await phone.key('WAKEUP');
  await show(phone, 'lock-screen');
  await shell('locksettings clear --old 1234; wm dismiss-keyguard');
  await phone.open();
  for (const [name, dark] of [['light', 'no'], ['dark', 'yes']]) {
    await shell(`cmd uimode night ${dark}; am start -n ${PACKAGE}/io.github.gmwester.swaydown.DetailsActivity`);
    await show(phone, `switches-${name}`);
    await shell('input swipe 500 1500 500 300 300');
    await show(phone, `details-${name}`);
    await phone.key('BACK');
  }
  await phone.open();
  await phone.video.tap('#full');
  await show(phone, 'full-screen');
}, { site, minutes: 3 });
