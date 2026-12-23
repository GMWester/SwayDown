// A small Download button in the corner of whatever thumbnail the mouse is on.

import { downloadable, ownButton } from './own-button.ts';
import type { PagePart } from './watch-button.ts';

const CORNER = 8;
/** Smaller pictures are avatars and icons. */
const SMALLEST = { width: 100, height: 56 };

const CSS = `
  :host { position: fixed; left: 0; top: 0; z-index: 2147483647; }
  button {
    display: grid; place-items: center; width: 32px; height: 32px; padding: 0; border: 0; border-radius: 8px;
    color: var(--sway-action, #8df7cd); background: var(--sway-ground, rgb(8 47 43 / 88%)); cursor: pointer;
  }
  button:hover { color: var(--sway-on-action, #082f2b); background: var(--sway-action, #8df7cd); }
  svg { width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 88; stroke-linecap: round; stroke-linejoin: round; }
`;

export function thumbnailButton(download: (address: string) => void): PagePart {
  let address = '';
  let place: DOMRect | null = null;
  const { element, button } = ownButton(CSS, '', () => download(address));
  // The mouse decides where it is, so it would only be in the way of moving through the page by keyboard.
  button.tabIndex = -1;

  const hide = () => {
    place = null;
    element.remove();
  };
  const over = (event: PointerEvent) => {
    const { target, clientX: x, clientY: y } = event;
    if (!(target instanceof Element) || target === element) return;
    const link = target.closest('a[href]');
    const leadsTo = downloadable(link);
    const picture = leadsTo && link!.querySelector('img, video')?.getBoundingClientRect();
    if (leadsTo && picture && picture.width >= SMALLEST.width && picture.height >= SMALLEST.height) {
      address = leadsTo;
      place = picture;
      element.style.translate = `${Math.max(0, picture.left) + CORNER}px ${Math.max(0, picture.top) + CORNER}px`;
      if (!element.isConnected) document.body.append(element);
      return;
    }
    // YouTube lays a moving preview over the thumbnail. That is still the same place.
    if (place && x >= place.left && x <= place.right && y >= place.top && y <= place.bottom) return;
    if (place) hide();
  };

  const quietly = { capture: true, passive: true };
  // Only the mouse leaving the whole page. Capturing would hear it leaving every single thing.
  const page = document.documentElement;
  return {
    on() {
      addEventListener('pointerover', over, quietly);
      addEventListener('scroll', hide, quietly);
      page.addEventListener('pointerleave', hide);
    },
    off() {
      hide();
      removeEventListener('pointerover', over, quietly);
      removeEventListener('scroll', hide, quietly);
      page.removeEventListener('pointerleave', hide);
    },
  };
}
