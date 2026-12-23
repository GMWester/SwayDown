// Photos of what the app itself puts on the display, for looking at. Only runs when it is asked for by name.

import { API, PACKAGE, pause, phoneTest, shell, type Phone } from './harness.ts';
import { site, watch } from './player.ts';

const show = async (phone: Phone, name: string) => {
  await pause(2500);
  console.log(`PHOTO ${name} ${(await phone.photo()).toString('base64')}`);
};

phoneTest('what the app shows', async (phone) => {
  await watch(phone, '/watch?v=first&loop&next=second');
  await phone.key('SLEEP');
  await pause(1500);
  await phone.key('WAKEUP');
  await show(phone, `lock-screen-${API}`);
  await shell('wm dismiss-keyguard');
  await phone.open();
  for (const dark of ['no', 'yes']) {
    await shell(`cmd uimode night ${dark}`);
    await shell(`am start -n ${PACKAGE}/io.github.gmwester.swaydown.DetailsActivity`);
    await show(phone, `details-${dark === 'yes' ? 'dark' : 'light'}-${API}`);
    await phone.key('BACK');
  }
  await phone.open();
  await phone.page.tap('#full');
  await show(phone, `full-screen-${API}`);
}, { site, minutes: 3 });
