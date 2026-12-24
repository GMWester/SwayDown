// Fingers on the page with the video, and what is to be seen of it.

import { readPng } from '../packaging/picture.ts';
import { swipe, touch, type Spot } from './glass.ts';
import { pause, until, type Phone } from './harness.ts';

export { NO_GLASS, swipe, touch, type Spot } from './glass.ts';

/** The middle of the large video, in dots of the display, and how many of them make one of the page's. */
export const large = (phone: Phone) =>
  phone.video.evaluate<Spot & { width: number; height: number; dots: number }>(
    `(() => { const box = document.querySelector('#v').getBoundingClientRect(); const dots = devicePixelRatio; return { x: (mozInnerScreenX + box.x + box.width / 2) * dots, y: (mozInnerScreenY + box.y + box.height / 2) * dots, width: box.width * dots, height: box.height * dots, dots }; })()`,
  );

/** The middle of the small video and its width: 64 high, at the left edge, on YouTube's bar if there is one. */
export async function small(phone: Phone, shape = 16 / 9): Promise<Spot & { width: number }> {
  const { dots, left, floor } = await phone.page.evaluate<{ dots: number; left: number; floor: number }>(
    `({ dots: devicePixelRatio, left: mozInnerScreenX, floor: mozInnerScreenY + innerHeight - (document.querySelector('ytm-pivot-bar-renderer')?.offsetHeight ?? 0) })`,
  );
  return { x: (left + 32 * shape) * dots, y: (floor - 32) * dots, width: 64 * shape * dots };
}

/** Whether the video covers YouTube, which then is not to move. */
export const isLarge = (phone: Phone) => phone.page.evaluate<boolean>('document.hidden');

/** Whether the video is to be seen at a place. The slim phone with Android 17 takes no photos. */
export async function showsVideo(phone: Phone, { x, y }: Spot): Promise<boolean> {
  return isVideo(readPng(await phone.photo()).at(Math.round(x), Math.round(y)));
}

const isVideo = ([red, green, blue]: readonly number[]) => Math.abs(red! - 2) < 14 && Math.abs(green! - 159) < 14 && Math.abs(blue! - 66) < 14;

/** What the video takes up on the display, to four dots, and how large the display is. */
export async function edges(phone: Phone) {
  const photo = readPng(await phone.photo());
  const box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  for (let y = 0; y < photo.height; y += 4) {
    for (let x = 0; x < photo.width; x += 4) {
      if (!isVideo(photo.at(x, y))) continue;
      box.left = Math.min(box.left, x);
      box.right = Math.max(box.right, x + 4);
      box.top = Math.min(box.top, y);
      box.bottom = Math.max(box.bottom, y + 4);
    }
  }
  return { ...box, width: photo.width, height: photo.height };
}

/** A swipe down on the video, until it is small. */
export async function shrink(phone: Phone): Promise<void> {
  const { x, y, height } = await large(phone);
  // Beside the middle, where the stand-in's video has a number.
  await swipe({ x: x * 0.5, y }, { x: x * 0.5, y: y + height * 4 });
  await until(async () => !(await isLarge(phone)), 'the page below to be there again');
  await pause(600);
}

/** Two fingers that move apart or together, along the line between two places, in shares of that line. */
export async function pinch(one: Spot, two: Spot, from: number, to: number): Promise<void> {
  const [x, y] = [(one.x + two.x) / 2, (one.y + two.y) / 2];
  const at = (end: Spot, share: number) => ({ x: x + (end.x - x) * share, y: y + (end.y - y) * share });
  const steps = Array.from({ length: 13 }, (_, step) => from + ((to - from) * step) / 12);
  await touch([...steps.map((share) => [at(one, share), at(two, share)]), []]);
}
