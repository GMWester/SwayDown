// Fingers on the page with the video, and what is to be seen of it.

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readPng } from '../packaging/picture.ts';
import { displaySize, pause, shell, until, type Phone } from './harness.ts';
import { adb } from './phone.ts';

export interface Spot {
  x: number;
  y: number;
}

/** The middle of the large video, in dots of the display, and how many of them make one of the page's. */
export const large = (phone: Phone) =>
  phone.video.evaluate<Spot & { width: number; height: number; dots: number }>(
    `(() => { const box = document.querySelector('#v').getBoundingClientRect(); const dots = devicePixelRatio; return { x: (mozInnerScreenX + box.x + box.width / 2) * dots, y: (mozInnerScreenY + box.y + box.height / 2) * dots, width: box.width * dots, height: box.height * dots, dots }; })()`,
  );

/** The middle of the small video: 64 high, at the left edge, on YouTube's bar if there is one. */
export async function small(phone: Phone, shape = 16 / 9): Promise<Spot> {
  const { dots, left, floor } = await phone.page.evaluate<{ dots: number; left: number; floor: number }>(
    `({ dots: devicePixelRatio, left: mozInnerScreenX, floor: mozInnerScreenY + innerHeight - (document.querySelector('ytm-pivot-bar-renderer')?.offsetHeight ?? 0) })`,
  );
  return { x: (left + 32 * shape) * dots, y: (floor - 32) * dots };
}

export const swipe = (from: Spot, to: Spot, time = 250) => shell(`input swipe ${[from.x, from.y, to.x, to.y, time].map(Math.round).join(' ')}`);

/** Whether the video covers YouTube, which then is not to move. */
export const isLarge = (phone: Phone) => phone.page.evaluate<boolean>('document.hidden');

/** Whether the video is to be seen at a place. The slim phone with Android 17 takes no photos. */
export async function showsVideo(phone: Phone, { x, y }: Spot): Promise<boolean> {
  const [red, green, blue] = readPng(await phone.photo()).at(Math.round(x), Math.round(y));
  return Math.abs(red - 2) < 14 && Math.abs(green - 159) < 14 && Math.abs(blue - 66) < 14;
}

/** A swipe down on the video, until it is small. */
export async function shrink(phone: Phone): Promise<void> {
  const { x, y, height } = await large(phone);
  // Beside the middle, where the stand-in's video has a number.
  await swipe({ x: x * 0.5, y }, { x: x * 0.5, y: y + height * 4 });
  await until(async () => !(await isLarge(phone)), 'the page below to be there again');
  await pause(600);
}

/** The glass of the phone, as its driver knows it: where to write to, and how far it counts. */
interface Glass {
  device: string;
  across: number;
  down: number;
  pressure: boolean;
}

async function findGlass(): Promise<Glass | undefined> {
  const devices = (await shell('getevent -p')).split(/(?=add device)/);
  // A virtual phone has several of them, for further displays.
  // Places of several fingers, and not keys with the same numbers.
  const touching = devices.filter((one) => /\b0035 +: value/.test(one) && /\b002f +: value/.test(one));
  const order = (one: string) => Number(/name: .*?(\d+)"/.exec(one)?.[1] ?? 0);
  const [found] = touching.sort((one, other) => order(one) - order(other));
  if (!found) return undefined;
  const reach = (axis: string) => {
    const most = new RegExp(`\\b${axis} +: value.*?max (\\d+)`).exec(found)?.[1];
    if (!most) throw new Error(`How far ${axis} goes is not to be found in\n${found}`);
    return Number(most);
  };
  return { device: /\/dev\/input\/event\d+/.exec(found)![0], across: reach('0035'), down: reach('0036'), pressure: /\b003a +: value/.test(found) };
}

const GLASS = await findGlass();
/** The slim phone with Android 17 has none. */
export const NO_GLASS = !GLASS && 'this phone takes no fingers';

const [SYNC, KEY, ABSOLUTE] = [0, 1, 3];
const event = (type: number, code: number, value: number) => {
  const bytes = Buffer.alloc(24);
  bytes.writeUInt16LE(type, 16);
  bytes.writeUInt16LE(code, 18);
  bytes.writeInt32LE(value, 20);
  return bytes;
};

/**
 * Several fingers on the glass itself, where Android's own tests know only one. Every step says where all
 * of them are, and none of them for lifting them all.
 */
export async function touch(steps: Spot[][], pace = 0.016): Promise<void> {
  const { device, across, down, pressure } = GLASS!;
  const [width, height] = await displaySize();
  const turned = Number(/mRotation=(?:ROTATION_)?(\d+)/.exec(await shell('dumpsys window'))?.[1] ?? 0);
  // The glass does not turn with the display.
  const place = ({ x, y }: Spot): [number, number] => (turned === 1 || turned === 90 ? [width - y, x] : turned === 3 || turned === 270 ? [y, height - x] : [x, y]);
  let there = 0;
  let id = 1;
  const written = steps.map((spots) => {
    const events = spots.flatMap((spot, at) => {
      const [x, y] = place(spot);
      return [
        event(ABSOLUTE, 0x2f, at),
        ...(there ? [] : [event(ABSOLUTE, 0x39, (id += 1)), ...(pressure ? [event(ABSOLUTE, 0x3a, 100)] : [])]),
        event(ABSOLUTE, 0x35, Math.round((x / width) * across)),
        event(ABSOLUTE, 0x36, Math.round((y / height) * down)),
      ];
    });
    if (spots.length && !there) events.push(event(KEY, 0x14a, 1));
    if (!spots.length) events.push(...Array.from({ length: there }, (_, at) => [event(ABSOLUTE, 0x2f, at), event(ABSOLUTE, 0x39, -1)]).flat(), event(KEY, 0x14a, 0));
    there = spots.length;
    return Buffer.concat([...events, event(SYNC, 0, 0)]);
  });
  const folder = mkdtempSync(join(tmpdir(), 'sway-fingers-'));
  try {
    written.forEach((bytes, at) => writeFileSync(join(folder, `step-${String(at).padStart(3, '0')}`), bytes));
    await shell('rm -rf /data/local/tmp/fingers');
    await adb('push', folder, '/data/local/tmp/fingers');
    await shell(`for step in /data/local/tmp/fingers/step-*; do cat $step > ${device}; sleep ${pace}; done`);
  } finally {
    rmSync(folder, { recursive: true });
  }
}

/** Two fingers that move apart or together, along the line between two places, in shares of that line. */
export async function pinch(one: Spot, two: Spot, from: number, to: number): Promise<void> {
  const [x, y] = [(one.x + two.x) / 2, (one.y + two.y) / 2];
  const at = (end: Spot, share: number) => ({ x: x + (end.x - x) * share, y: y + (end.y - y) * share });
  const steps = Array.from({ length: 13 }, (_, step) => from + ((to - from) * step) / 12);
  await touch([...steps.map((share) => [at(one, share), at(two, share)]), []]);
}
