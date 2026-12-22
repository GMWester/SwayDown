// Hands every YouTube page what has to run in it.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ipcMain, type Session } from 'electron';
import type { WantedButtons } from '../../../../packages/page/src/isolated/buttons.ts';
import type { PageColors } from '../../../../packages/page/src/isolated/colors.ts';
import type { Appearance } from './appearance.ts';
import type { Blocker } from './blocking/blocker.ts';
import { isSwayPage } from './navigation.ts';
import type { SettingsStore } from './settings-store.ts';

export interface PageStart {
  /** Runs in the page itself, before anything of its own. */
  scripts: string;
  css: string;
  buttons: WantedButtons;
  colors: PageColors | null;
}

export function servePageScripts(folder: string, session: Session, blocker: Blocker, settings: SettingsStore, appearance: Appearance): void {
  const read = (name: string) => readFileSync(join(folder, `${name}.js`), 'utf8');
  const own = { cleanLinks: read('clean-share'), keepPlaying: read('keep-playing') };

  // The page waits for this answer: anything later would come after YouTube's own first script.
  ipcMain.on('youtube:start', (event) => {
    const page = event.senderFrame?.url ?? '';
    if (event.sender.session !== session || !isSwayPage(page)) {
      event.returnValue = { scripts: '', css: '', buttons: { downloadButtons: false, thumbnailButtons: false }, colors: null } satisfies PageStart;
      return;
    }
    const wanted = settings.get().page;
    const { scripts, css } = blocker.forPage(page);
    event.returnValue = {
      scripts: [scripts, wanted.cleanLinks && own.cleanLinks, wanted.keepPlaying && own.keepPlaying].filter(Boolean).join('\n'),
      css,
      buttons: { downloadButtons: wanted.downloadButtons, thumbnailButtons: wanted.thumbnailButtons },
      colors: appearance.forPage(page),
    } satisfies PageStart;
  });
}
