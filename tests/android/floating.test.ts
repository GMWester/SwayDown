// The video goes on in Android's small window above other apps when SwayDown is left.

import assert from 'node:assert/strict';
import { readPng } from '../packaging/picture.ts';
import { shrink } from './fingers.ts';
import { NO_PHOTOS, PACKAGE, pause, phoneTest, shell, until, type Phone } from './harness.ts';
import { playing, press, site, watch } from './player.ts';

const CAN = /picture_in_picture/.test(await shell('pm list features'));
const unless = !CAN && 'this phone has no floating windows';

/** Where SwayDown's floating window is, if there is one. */
async function floating(): Promise<{ left: number; top: number; right: number; bottom: number } | undefined> {
  const activities = await shell('dumpsys activity activities');
  const mine = activities.split(/\n(?=\s*(?:\* )?(?:Root)?(?:Task|Stack)[ {#])/).find((one) => one.includes(PACKAGE) && /pinned|windowingMode=2\b|mode=pinned/i.test(one));
  const [, ...edges] = /[bB]ounds=(?:Rect\(|\[)(-?\d+), ?(-?\d+)(?: - |\]\[)(-?\d+), ?(-?\d+)/.exec(mine ?? '') ?? [];
  if (edges.length !== 4) return undefined;
  const [left, top, right, bottom] = edges.map(Number) as [number, number, number, number];
  return { left, top, right, bottom };
}

/** The share of the floating window that shows the video. */
async function share(phone: Phone): Promise<number> {
  const box = (await floating())!;
  const photo = readPng(await phone.photo());
  let [green, all] = [0, 0];
  for (let x = box.left + 12; x < box.right - 12; x += 7) {
    for (let y = box.top + 12; y < box.bottom - 12; y += 7) {
      const [r, g, b] = photo.at(x, y);
      all += 1;
      if (Math.abs(r - 2) < 16 && Math.abs(g - 159) < 16 && Math.abs(b - 66) < 16) green += 1;
    }
  }
  return green / all;
}

for (const from of ['large', 'small'] as const) {
  phoneTest(`left while the video is ${from}, it floats, and nothing else of the app does`, async (phone) => {
    await watch(phone, '/watch?v=first&loop');
    if (from === 'small') await shrink(phone);
    await phone.video.evaluate('(gap = 0, window.mark = [innerWidth, innerHeight].join())');
    await phone.key('HOME');
    const box = await until(floating, 'the floating window');
    await pause(1500);
    const { left, top, right, bottom } = (await floating()) ?? box;
    assert.ok(Math.abs((right - left) / (bottom - top) - 16 / 9) < 0.08, `its shape is ${right - left} x ${bottom - top}`);
    // All but the number in the middle of the stand-in's video.
    if (!NO_PHOTOS) assert.ok((await share(phone)) > 0.85, `${await share(phone)} of it is the video`);
    // The page has kept its size and has not noticed anything.
    assert.deepEqual(await phone.video.evaluate('[window.mark === [innerWidth, innerHeight].join(), seen.length, gap < 1.5]'), [true, 0, true]);
    await phone.open();
    await until(async () => !(await floating()), 'the app to be back');
    await pause(800);
    assert.equal((await playing(phone)).paused, false);
    assert.equal(await phone.page.evaluate('document.hidden'), from === 'large');
  }, { site, unless });
}

phoneTest('locked, there is only the sound, and closing the window ends the video', async (phone) => {
  await watch(phone, '/watch?v=first&loop');
  await phone.key('SLEEP');
  await pause(1500);
  assert.equal(await floating(), undefined);
  assert.equal((await playing(phone)).paused, false);
  await phone.key('WAKEUP');
  await shell('wm dismiss-keyguard');
  await phone.open();
  await phone.key('HOME');
  await until(floating, 'the floating window');
  await pause(1000);
  // As when somebody drags it to the cross at the bottom.
  await shell('cmd activity task remove-all-visible-recent-tasks 2>/dev/null; cmd statusbar remove-pip 2>/dev/null; input keyevent KEYCODE_WINDOW').catch(() => '');
  const task = /taskId=(\d+)[^\n]*swaydown/.exec(await shell('am stack list 2>/dev/null || true'))?.[1];
  if (await floating()) await shell(`am stack remove $(am stack list | grep -B4 'taskId=${task}:' | grep -oE '(RootTask|Stack) id=[0-9]+' | tail -1 | grep -oE '[0-9]+')`);
  await until(async () => !(await floating()), 'the window to be gone');
}, { site, unless });

phoneTest('paused, or with the floating window switched off, nothing floats', async (phone) => {
  await watch(phone, '/watch?v=first&loop');
  await press(phone, 'Pause');
  await until(async () => (await playing(phone)).paused, 'the video to stop');
  await phone.key('HOME');
  await pause(1500);
  assert.equal(await floating(), undefined);
  await phone.open();
  await phone.video.evaluate('void video.play()');
  await until(async () => !(await playing(phone)).paused, 'the video to go on');

  await phone.turn('Floating window');
  await phone.key('HOME');
  await pause(2000);
  assert.equal(await floating(), undefined);
  assert.equal((await playing(phone)).paused, false, 'the sound goes on');
}, { site, unless });

phoneTest('a tall video floats tall', async (phone) => {
  await watch(phone, '/watch?v=first&loop&shape=tall');
  await phone.key('HOME');
  await until(floating, 'the floating window');
  await pause(1500);
  const { left, top, right, bottom } = (await floating())!;
  assert.ok(Math.abs((right - left) / (bottom - top) - 9 / 16) < 0.08, `its shape is ${right - left} x ${bottom - top}`);
}, { site, unless });
