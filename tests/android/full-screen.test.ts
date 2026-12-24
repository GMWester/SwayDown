import assert from 'node:assert/strict';
import { readPng, strangeEdges } from '../packaging/picture.ts';
import { edges, large, pinch, shrink, swipe } from './fingers.ts';
import { html, NO_PHOTOS, NO_TURNING, pause, phoneTest, shell, until, type Phone } from './harness.ts';
import { onlySound, playing, site, watch } from './player.ts';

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

phoneTest('turning the phone fills the display with the video, and turning it back leaves it', async (phone) => {
  await watch(phone, '/watch?v=first&loop&fill');
  await phone.video.evaluate('(gap = 0)');
  await shell('settings put system user_rotation 1');
  await until(() => phone.video.evaluate('Boolean(document.fullscreenElement)'), 'full screen');
  await fillsDisplay(phone);
  await shell('settings put system user_rotation 0');
  await until(() => phone.video.evaluate('!document.fullscreenElement'), 'the page');
  assert.ok(await upright());
  assert.deepEqual(await phone.video.evaluate('[seen.length, gap < 1.5]'), [0, true]);

  // The small player stays on YouTube's bar, whichever way the phone is held. While it turns the
  // display, Android listens to nobody.
  await pause(2000);
  await shrink(phone);
  await shell('settings put system user_rotation 1');
  await until(async () => !(await upright()), 'the display to turn');
  await pause(1500);
  assert.equal(await phone.video.evaluate('Boolean(document.fullscreenElement)'), false);
  // 64 high, at the left edge or beside the camera there, and as far down as there is room.
  const dots = await phone.page.evaluate<number>('devicePixelRatio');
  console.log(await phone.page.evaluate('[mozInnerScreenX, mozInnerScreenY, innerWidth, innerHeight, screen.width, screen.height, visualViewport.width, visualViewport.height].join()'));
  await until(async () => {
    const box = await edges(phone);
    const fits = Math.abs(box.bottom - box.top - 64 * dots) < 9 && Math.abs(box.right - box.left - (64 * dots * 16) / 9) < 9 && box.left < 60 * dots && box.bottom > box.height - 30 * dots;
    if (!fits) throw new Error(JSON.stringify([dots, box]));
    return true;
  }, 'the small video, sideways');
  await shell('settings put system user_rotation 0');
  await until(upright, 'the display to turn back');
}, { site, unless: NO_TURNING });

phoneTest('a swipe up on the video fills the display', async (phone) => {
  await watch(phone, '/watch?v=first&loop&fill');
  const { x, y, height } = await large(phone);
  await swipe({ x: x * 0.5, y: y + height * 0.35 }, { x: x * 0.5, y: y - height * 0.35 });
  await until(async () => !(await upright()), 'the display to turn');
  await fillsDisplay(phone);
  console.log(await phone.video.evaluate('touched.join()'));
}, { site, unless: NO_TURNING });

phoneTest('pulled down on the description, the video fills the display upright', async (phone) => {
  await watch(phone, '/watch?v=first&loop');
  // As after two fingers apart in full screen, which is for a phone that is held sideways.
  await phone.video.evaluate(`void document.dispatchEvent(new CustomEvent('sway-fill', { detail: 'true' }))`);
  await phone.video.evaluate('(gap = 0, window.mark = 1)');
  const { x, y, height, dots } = await large(phone);
  const below = { x: x * 1.5, y: y + height * 1.4 };
  const isFull = () => phone.video.evaluate<boolean>('Boolean(document.fullscreenElement)');

  // A little is not enough.
  await swipe(below, { x: below.x, y: below.y + 50 * dots }, 700);
  await pause(1200);
  assert.equal(await isFull(), false);

  await swipe(below, { x: below.x, y: below.y + height * 2.5 });
  await until(isFull, 'full screen');
  await pause(1200);
  assert.ok(await upright());
  if (!NO_PHOTOS) {
    await until(async () => {
      const photo = readPng(await phone.photo());
      const [middle, edge] = [photo.height / 2, height / 2];
      for (const [name, at, video] of [['the middle', middle, true], ['above', middle - edge - 40, false], ['below', middle + edge + 40, false], ['the top', 5, false], ['the bottom', photo.height - 5, false]] as const) {
        const colour = photo.at(Math.round(photo.width * 0.2), Math.round(at));
        const expected = video ? GREEN : [0, 0, 0];
        assert.ok(colour.every((part, i) => Math.abs(part - expected[i]!) < 14), `${name} is ${colour.join(' ')}`);
      }
      return true;
    }, 'the video in the middle of black', 5000);
  }
  assert.deepEqual(await phone.video.evaluate('[window.mark, seen.length, gap < 1.5]'), [1, 0, true]);

  // Down on the video leaves it, as YouTube has it.
  await swipe({ x: x * 0.5, y: y + height * 1.5 }, { x: x * 0.5, y: y + height * 3 });
  await until(async () => !(await isFull()), 'the page');

  // With something left to scroll back, the same movement only scrolls.
  await phone.video.evaluate('scrollTo(0, 300)');
  await pause(300);
  await swipe(below, { x: below.x, y: below.y + height * 2.5 });
  await until(() => phone.video.evaluate('scrollY === 0'), 'the page to scroll back');
  await pause(1000);
  assert.equal(await isFull(), false);
}, { site });

phoneTest('two fingers apart leave no bars, together they bring them back, and the next video remembers', async (phone) => {
  // The stand-in's video is less wide than the display, so that there are bars at both sides.
  await watch(phone, '/watch?v=first&loop');
  await phone.video.tap('#full');
  await until(async () => !(await upright()), 'the display to turn');
  await pause(1000);
  const { width, height } = readPng(await phone.photo());
  const fingers = [{ x: width * 0.3, y: height * 0.5 }, { x: width * 0.7, y: height * 0.5 }] as const;
  const bars = async () => strangeEdges(readPng(await phone.photo()), 3, GREEN).length > 0;
  assert.ok(await bars());
  // While the display is still turning, no finger counts. Anybody would do it again.
  const pinchUntil = (from: number, to: number, there: boolean, what: string) =>
    until(async () => {
      await pinch(...fingers, from, to);
      await pause(700);
      return (await bars()) === there;
    }, what, 25_000);
  await pinchUntil(0.4, 1.4, false, 'the bars to go');
  await phone.key('BACK');
  await until(() => phone.video.evaluate('!document.fullscreenElement'), 'the page');
  // The button is only where it seems to be once everything has turned back.
  await until(upright, 'the display to turn back');
  await pause(1000);
  await phone.video.evaluate(`document.querySelector('#related').click()`);
  await until(async () => (await playing(phone)).video === 'related', 'the next video');
  // The page has just moved back into its place, and a tap may land beside the button.
  await until(async () => {
    if (await upright()) await phone.video.tap('#full');
    await pause(1500);
    return !(await upright());
  }, 'the display to turn', 20_000);
  await until(async () => !(await bars()), 'the next video to have none');
  await pinchUntil(1.4, 0.4, true, 'the bars to be back');
}, { site, unless: NO_PHOTOS || NO_TURNING, minutes: 2 });

phoneTest('otherwise the page keeps clear of the bars and of the keyboard', async (phone) => {
  const height = await longSide();
  const [, before] = await size(phone);
  // The clock is above the page and the gesture bar below it.
  assert.ok(before < height - 60 && before > height * 0.8, `${before} of ${height}`);
  await phone.page.touch('#field');
  // As in Firefox, the page keeps its size. The part of it that can be seen gets smaller.
  await until(async () => (await phone.page.evaluate<number>('visualViewport.height * devicePixelRatio')) < before - 200, 'the keyboard to take its place');
  // Letter by letter, as a person types. Android's keyboard takes a moment to look at what others have
  // typed, and puts the caret back where it was then.
  for (const typed of ['h', 'he', 'hel', 'hell', 'hello']) {
    await shell(`input text ${typed.at(-1)}`);
    await until(() => phone.page.evaluate(`document.querySelector('#field').value === '${typed}'`), `"${typed}" in the field`);
    await pause(400);
  }
  await until(
    () => phone.page.evaluate(`document.querySelector('#field').getBoundingClientRect().bottom <= visualViewport.offsetTop + visualViewport.height + 10`),
    'the field to be in sight',
  );
}, { site: () => html('<div style="height: 90vh">Above</div><input id="field"><div style="height: 50vh">Below</div>', '<meta name="viewport" content="width=device-width">'), unless: NO_TURNING });

phoneTest('the display stays on for a video, and goes dark when only the sound is left', async (phone) => {
  const dark = async () => /mWakefulness=(Asleep|Dozing)/.test(await shell('dumpsys power | grep mWakefulness='));
  // A floating video is there to be seen, too.
  await onlySound(phone);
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
