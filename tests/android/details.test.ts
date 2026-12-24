import assert from 'node:assert/strict';
import { html, PACKAGE, pause, phoneTest, shell, until, type Phone } from './harness.ts';
import { onlySound, player, playing, press, watch } from './player.ts';
import type { Request } from '../stand-in/internet.ts';

const site = (request: Request) => player(request) ?? html('<h1>Start</h1><textarea id="field"></textarea>');
const openDetails = () => shell(`am start -n ${PACKAGE}/io.github.gmwester.swaydown.DetailsActivity`);

/** The details the way they reach somebody else: copied, and pasted into the page. */
async function details(phone: Phone): Promise<string> {
  await openDetails();
  await phone.tapText('Copy details');
  await phone.key('BACK');
  await phone.page.open('/');
  await phone.page.tap('#field');
  await phone.page.paste();
  return until(() => phone.page.evaluate<string>(`document.querySelector('#field').value`), 'the pasted details');
}

phoneTest('the details say what happened, and not what was watched', async (phone) => {
  await watch(phone, '/watch?v=first&loop');
  await phone.key('SLEEP');
  await pause(3000);
  await press(phone, 'Pause');
  await until(async () => (await playing(phone)).paused, 'the video to stop');
  await phone.key('WAKEUP');
  await shell('wm dismiss-keyguard');
  await phone.open();
  // This is what it looks like when YouTube stops a video by itself.
  await onlySound(phone);
  await phone.video.evaluate('video.play()');
  await phone.key('HOME');
  await pause(3000);
  await phone.video.evaluate('video.pause()');
  await pause(500);
  await phone.open();

  // Puts the video away, to get to the page below it.
  await phone.key('BACK');
  const text = await details(phone);
  assert.match(text, /^SwayDown(?: test)? \d+\.\d+\.\d+, update \d+\nEngine 162[\d.]+, uBlock Origin 1\.78\.0\nDownloads: .+\nAndroid \d+.*\nBlock ads and trackers: on\nKeep playing: on\nPlain links: on\n/);
  assert.match(text, /Android holds the app back in the background: no/);
  const happened = [
    'SwayDown started', 'On the display', 'Playing', 'Off the display, which is dark', 'Pause was pressed outside the page', 'Not playing, as ordered from outside',
    'Playing', 'Off the display', 'Not playing, stopped by the page while off the display', 'On the display',
  ];
  let from = 0;
  for (const one of happened) {
    const at = text.indexOf(`  ${one}\n`, from);
    assert.ok(at > 0, `"${one}" is missing or in the wrong place in:\n${text}`);
    from = at;
  }
  assert.match(text, /Picture 320 x 180, \d+ frames shown, \d+ left out/);
  assert.doesNotMatch(text, /Video first|A channel|watch\?|youtube\.com/);
}, { site });

phoneTest('the page opens at its top, however much has happened', async (phone) => {
  for (let times = 0; times < 5; times += 1) {
    await phone.key('HOME');
    await phone.open();
  }
  await openDetails();
  const seen = await until(async () => /Block ads and trackers/.exec(await phone.screen())?.input, 'the switches');
  assert.match(seen, /^SwayDown(?: test)?\nBlock ads and trackers/m);
}, { site });

phoneTest('the details can be sent, and open from the app\'s icon', async (phone) => {
  await openDetails();
  await phone.tapText('Send details');
  await until(async () => /START u0 \{act=android\.intent\.action\.CHOOSER/.test(await shell('logcat -d')), 'the share window');
  assert.match(await shell('dumpsys shortcut'), /Details and switches/);
}, { site });
