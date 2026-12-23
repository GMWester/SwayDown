import assert from 'node:assert/strict';
import { readPng, strangeEdges } from '../packaging/picture.ts';
import { html, pause, phoneTest, shell, until, type Phone } from './harness.ts';
import { player, playing, watch } from './player.ts';

const GREEN = [0, 160, 64];
/** Which way the display is turned: 0 is upright. */
const turned = async () => Number(/mCurrentRotation=(?:ROTATION_)?(\d+)/.exec(await shell('dumpsys window displays'))?.[1]) % 360;
const barsShown = async () => /(statusBars|ITYPE_STATUS_BAR).*?visible=true/.test(await shell(`dumpsys window | grep -iE 'InsetsSource .*(statusBars|ITYPE_STATUS_BAR)'`));
/** Phones since Android 9 may have a camera in the display, and Android can pretend to. */
const CAMERA = 'com.android.internal.display.cutout.emulation.tall';

async function fillsDisplay(phone: Phone): Promise<void> {
  const picture = await until(async () => {
    const picture = readPng(await phone.photo());
    // The bars take a moment to slide away.
    return strangeEdges(picture).length === 0 && picture;
  }, 'the video to reach every edge').catch(async (problem) => {
    throw new Error(`${problem.message}\n${strangeEdges(readPng(await phone.photo())).join('\n')}`);
  });
  assert.ok(picture.at(2, 2).every((part, index) => Math.abs(part - GREEN[index]!) < 12), `the video's colour, not ${picture.at(2, 2)}`);
}

async function withCamera(run: () => Promise<void>): Promise<void> {
  await shell(`cmd overlay enable-exclusive --category ${CAMERA}`).catch(() => '');
  await pause(1500);
  try {
    await run();
  } finally {
    await shell(`cmd overlay disable ${CAMERA}`).catch(() => '');
  }
}

phoneTest('a video in full screen covers the whole display, also around the camera, and Back leaves it', (phone) =>
  withCamera(async () => {
    // As wide as the display itself, or black bars above and below would be right.
    await watch(phone, '/watch?v=first&loop&fill');
    await phone.page.tap('#full');
    await until(async () => (await turned()) % 180 === 90 || (await turned()) % 2 === 1, 'the display to turn');
    await fillsDisplay(phone);
    assert.equal(await barsShown(), false);

    await phone.key('BACK');
    await until(() => phone.page.evaluate('!document.fullscreenElement'), 'the page');
    await until(async () => (await turned()) === 0, 'the display to turn back');
    await until(barsShown, 'the bars');
    assert.equal((await playing(phone)).video, 'first');
  }), { site: player });

phoneTest('a tall video fills the display upright', (phone) =>
  withCamera(async () => {
    await watch(phone, '/watch?v=first&loop&shape=tall&fill');
    await phone.page.tap('#full');
    await fillsDisplay(phone);
    assert.equal(await turned(), 0);
  }), { site: player });

phoneTest('otherwise the page keeps clear of the bars and of the keyboard', async (phone) => {
  const size = () => phone.page.evaluate<number[]>('[innerWidth, innerHeight].map((one) => Math.round(one * devicePixelRatio))');
  const [, height = 0] = /(\d+)x(\d+)/.exec(await shell('wm size'))!.slice(1).map(Number);
  const [, before = 0] = await size();
  // The clock is above the page and the gesture bar below it.
  assert.ok(before < height - 60 && before > height * 0.8, `${before} of ${height}`);
  await phone.page.tap('#field');
  await until(async () => (await size())[1]! < before - 200, 'the keyboard to take its place');
  assert.ok(await phone.page.evaluate(`document.querySelector('#field').getBoundingClientRect().bottom <= innerHeight`));
}, { site: () => html('<div style="height: 90vh">Above</div><input id="field"><div style="height: 50vh">Below</div>', '<meta name="viewport" content="width=device-width">') });

phoneTest('the display stays on for a video, and goes dark when only the sound is left', async (phone) => {
  const dark = async () => /mWakefulness=(Asleep|Dozing)/.test(await shell('dumpsys power | grep mWakefulness='));
  await shell('svc power stayon false; settings put system screen_off_timeout 5000');
  try {
    await watch(phone, '/watch?v=first&loop');
    await pause(12_000);
    assert.equal(await dark(), false);
    await phone.key('HOME');
    await until(dark, 'the display to go dark', 25_000);
    assert.equal((await playing(phone)).paused, false);
  } finally {
    await shell('settings put system screen_off_timeout 1800000; svc power stayon true; input keyevent KEYCODE_WAKEUP');
  }
}, { site: player });
