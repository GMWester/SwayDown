// Fingers on the glass of the phone.

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { adb, shell } from './phone.ts';

/** In dots of the display. */
export interface Spot {
  x: number;
  y: number;
}

/** Width and height of the display when it is upright. A test may have changed them. */
export const displaySize = async () => (await shell('wm size')).match(/\d+x\d+/g)!.at(-1)!.split('x').map(Number) as [number, number];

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
  // In quarters.
  const turned = Number(/mOverrideDisplayInfo=DisplayInfo\{.*?rotation (\d)/.exec(await shell('dumpsys display'))![1]);
  // The glass does not turn with the display.
  const place = ({ x, y }: Spot): [number, number] => (turned === 1 ? [width - y, x] : turned === 3 ? [y, height - x] : [x, y]);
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

/*
 * Android has a tool of its own for fingers, but on a busy machine it leaves out the way between the two ends
 * of a swipe. And before Android 9 it says of every movement that it began just now, which no finger does: the
 * engine then takes none of them for a part of the same touch. So it is only for phones without a glass.
 */
export async function swipe(from: Spot, to: Spot, time = 250): Promise<void> {
  // On a busy phone that tool lifts the finger where it was last seen, which may be halfway. With more time that is near the end.
  if (!GLASS) return void (await shell(`input swipe ${[from.x, from.y, to.x, to.y, Math.max(time * 3, 700)].map(Math.round).join(' ')}`));
  // Every step takes a little longer than its pace.
  const steps = Math.max(5, Math.round(time / 25));
  await touch([...Array.from({ length: steps + 1 }, (_, step) => [{ x: from.x + ((to.x - from.x) * step) / steps, y: from.y + ((to.y - from.y) * step) / steps }]), []]);
}

export async function tapAt(spot: Spot): Promise<void> {
  if (!GLASS) return void (await shell(`input tap ${Math.round(spot.x)} ${Math.round(spot.y)}`));
  await touch([[spot], []], 0.05);
}
