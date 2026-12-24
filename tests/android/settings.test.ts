// The settings in SwayDown's window: everything that can be switched off, and what the app is made of.

import assert from 'node:assert/strict';
import { says, settings } from './downloading.ts';
import { html, insist, PACKAGE, phoneTest, shell, until, type Phone } from './harness.ts';

const site = () => html('<h1>Start</h1>', '<meta name="viewport" content="width=device-width">');

/** Turns one of the switches in the window, by its name. */
async function flip(phone: Phone, name: string): Promise<void> {
  const mark = `[...document.querySelectorAll('label.setting')].find((one) => one.querySelector('b')?.textContent === ${JSON.stringify(name)})`;
  const id = await phone.window.evaluate<string>(`(() => { const one = ${mark}; one.scrollIntoView({ block: 'center' }); return one.id ||= 'switch-' + Math.random().toString(36).slice(2); })()`);
  await phone.window.touch(`#${id}`);
}
/** Presses the button beside one of the entries. */
async function open(phone: Phone, name: string): Promise<void> {
  const button = `[...document.querySelectorAll('.setting')].find((one) => one.querySelector('b')?.textContent === ${JSON.stringify(name)})?.querySelector('button')`;
  await until(() => phone.window.evaluate(`Boolean(${button})`), `the button beside "${name}"`);
  await phone.window.evaluate(`(() => { const one = ${button}; one.scrollIntoView({ block: 'center' }); one.id = 'the-button'; })()`);
  await phone.window.touch('#the-button');
}
const isOn = (phone: Phone, name: string) =>
  phone.window.evaluate<boolean>(`[...document.querySelectorAll('label.setting')].find((one) => one.querySelector('b')?.textContent === ${JSON.stringify(name)}).querySelector('input').checked`);

phoneTest('every switch is in the window, counts at once and everywhere, and the app says what it is made of', async (phone) => {
  await settings(phone);
  for (const name of ['Block ads and trackers', 'Keep playing', 'Plain links', 'Small player', 'Download button', 'No "Open App" buttons', 'Shorts', 'Subscriptions']) {
    await says(phone, name);
    assert.equal(await isOn(phone, name), true, name);
  }
  await phone.keep('settings');

  // The page is loaded anew without it.
  await phone.page.evaluate('void (window.mark = 1)');
  await flip(phone, 'Plain links');
  await until(async () => !(await isOn(phone, 'Plain links')), 'the switch to turn');
  await until(() => phone.page.evaluate('window.mark === undefined'), 'the page to be loaded anew');
  assert.match(await shell(`cat /data/data/${PACKAGE}/shared_prefs/settings.xml`), /name="plainLinks" value="false"/);

  await says(phone, /Version \d+\.\d+\.\d+[^]*Firefox's engine 162[^]*uBlock Origin 1\.\d+/);
  await insist(() => open(phone, 'uBlock Origin'), async () => /^moz-extension:.*dashboard\.html/.test(await phone.window.address()), "uBlock Origin's own settings");
  await phone.keep('settings-ublock');
  await phone.key('BACK');
  await settings(phone);
  await insist(() => open(phone, 'Links and details'), async () => /DetailsActivity/.test(await shell('dumpsys window | grep mCurrentFocus')), 'the details');
  await until(async () => /Plain links/.test(await phone.screen()), 'the switches there');
}, { site, minutes: 2 });
