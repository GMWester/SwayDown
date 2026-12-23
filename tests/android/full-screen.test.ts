import assert from 'node:assert/strict';
import { readPng, strangeEdges } from '../packaging/picture.ts';
import { html, NO_TURNING, pause, phoneTest, shell, until, type Phone } from './harness.ts';
import { site, playing, watch } from './player.ts';

/** The video, as the phone decodes it. */
const GREEN = [2, 159, 66] as const;
const upright = async () => {
  const [, width, height] = /cur=(\d+)x(\d+)/.exec(await shell('dumpsys window displays'))!.map(Number);
  return width! < height!;
};
/** Width and height of the page and of the display, in the display's own dots. */
const size = (phone: Phone, part: 'page' | 'video' = 'page') => phone[part].evaluate<[number, number]>('[innerWidth, innerHeight].map((one) => Math.round(one * devicePixelRatio))');
const longSide = async () => Math.max(...(await shell('wm size')).match(/(\d+)x(\d+)/)!.slice(1).map(Number));
/** Phones since Android 9 may have a camera in the display, and Android can pretend to. */
const CAMERA = 'com.android.internal.display.cutout.emulation.tall';

async function fillsDisplay(phone: Phone): Promise<void> {
  // The bars take a moment to slide away.
  await until(async () => strangeEdges(readPng(await phone.photo()), 3, GREEN).length === 0, 'the video to reach every edge').catch(async (problem) => {
    const photo = await phone.photo();
    console.log(`PHOTO full-screen ${photo.toString('base64')}`);
    throw new Error(`${problem.message}\n${strangeEdges(readPng(photo), 3, GREEN).join('\n')}`);
  });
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
    await phone.video.tap('#full');
    await until(async () => !(await upright()), 'the display to turn');
    await fillsDisplay(phone);

    await phone.key('BACK');
    await until(() => phone.video.evaluate('!document.fullscreenElement'), 'the page');
    await until(upright, 'the display to turn back');
    await until(async () => (await size(phone, 'video'))[1] < (await longSide()) - 60, 'the bars to have their place again');
    assert.equal((await playing(phone)).video, 'first');
  }), { site, unless: NO_TURNING });

phoneTest('a tall video fills the display upright', (phone) =>
  withCamera(async () => {
    await watch(phone, '/watch?v=first&loop&shape=tall&fill');
    await phone.video.tap('#full');
    await fillsDisplay(phone);
    assert.ok(await upright());
  }), { site, unless: NO_TURNING });

phoneTest('otherwise the page keeps clear of the bars and of the keyboard', async (phone) => {
  const height = await longSide();
  const [, before] = await size(phone);
  // The clock is above the page and the gesture bar below it.
  assert.ok(before < height - 60 && before > height * 0.8, `${before} of ${height}`);
  await phone.page.touch('#field');
  // As in Firefox, the page keeps its size. The part of it that can be seen gets smaller.
  await until(async () => (await phone.page.evaluate<number>('visualViewport.height * devicePixelRatio')) < before - 200, 'the keyboard to take its place');
  // Letter by letter, as a person types. All at once they can overtake each other in the engine.
  for (const letter of 'hello') await shell(`input text ${letter}`);
  await until(
    () => phone.page.evaluate(`document.querySelector('#field').value === 'hello' && document.querySelector('#field').getBoundingClientRect().bottom <= visualViewport.offsetTop + visualViewport.height + 10`),
    'the field to be in sight',
  );
}, { site: () => html('<div style="height: 90vh">Above</div><input id="field"><div style="height: 50vh">Below</div>', '<meta name="viewport" content="width=device-width">'), unless: NO_TURNING });

phoneTest('the display stays on for a video, and goes dark when only the sound is left', async (phone) => {
  const dark = async () => /mWakefulness=(Asleep|Dozing)/.test(await shell('dumpsys power | grep mWakefulness='));
  await watch(phone, '/watch?v=first&loop');
  await shell('svc power stayon false; settings put system screen_off_timeout 5000');
  try {
    await pause(12_000);
    assert.equal(await dark(), false);
    await phone.key('HOME');
    await until(dark, 'the display to go dark', 25_000);
    assert.equal((await playing(phone)).paused, false);
  } finally {
    await shell('settings put system screen_off_timeout 1800000; svc power stayon true; input keyevent KEYCODE_WAKEUP');
  }
}, { site });
