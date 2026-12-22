// Which of SwayDown's buttons are on YouTube's pages.

import { thumbnailButton } from './thumbnail-button.ts';
import { watchButton, type PagePart } from './watch-button.ts';

export interface WantedButtons {
  downloadButtons: boolean;
  thumbnailButtons: boolean;
}

export function pageButtons(download: (address: string) => void): (wanted: WantedButtons) => void {
  const parts: Record<keyof WantedButtons, PagePart> = {
    downloadButtons: watchButton(download),
    thumbnailButtons: thumbnailButton(download),
  };
  const now: WantedButtons = { downloadButtons: false, thumbnailButtons: false };
  return (wanted) => {
    for (const name of ['downloadButtons', 'thumbnailButtons'] as const) {
      if (wanted[name] === now[name]) continue;
      now[name] = wanted[name];
      if (wanted[name]) parts[name].on();
      else parts[name].off();
    }
  };
}
