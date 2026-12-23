// Fingers on the page with the video, and what is to be seen of it.

import { readPng } from '../packaging/picture.ts';
import { pause, shell, until, type Phone } from './harness.ts';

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

/**
 * Two fingers that move apart or together, along the line between two places, in shares of that line.
 * Without moving it is a tap. Several of them follow each other closely.
 */
export async function pinch(one: Spot, two: Spot, from: number, to: number, times = 1): Promise<void> {
  const [x, y] = [(one.x + two.x) / 2, (one.y + two.y) / 2];
  const at = (end: Spot, share: number) => [x + (end.x - x) * share, y + (end.y - y) * share].map(Math.round);
  const places = [...at(one, from), ...at(one, to), ...at(two, from), ...at(two, to), from === to ? 1 : 20].join(',');
  const lines = ['type= raw events', 'count= 1', 'speed= 1.0', 'start data >>', ...Array.from({ length: times }, () => [`PinchZoom(${places})`, 'UserWait(60)']).flat()];
  await shell(`printf '%s\\n' ${lines.map((line) => `'${line}'`).join(' ')} > /data/local/tmp/pinch.txt; monkey -f /data/local/tmp/pinch.txt 1`);
}
