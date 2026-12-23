// Hands every YouTube page what has to run in it.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BrowserWindow, ipcMain, WebContentsView, type Session, type WebContents } from 'electron';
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
  /** The window fills the screen. */
  full: boolean;
}

const NOTHING: PageStart = { scripts: '', css: '', buttons: { downloadButtons: false, thumbnailButtons: false }, colors: null, full: false };

export function servePageScripts(folder: string, session: Session, blocker: Blocker, settings: SettingsStore, appearance: Appearance): void {
  const read = (name: string) => readFileSync(join(folder, `${name}.js`), 'utf8');
  const own = { cleanLinks: read('clean-share'), keepPlaying: read('keep-playing') };

  // The page waits for this answer: anything later would come after YouTube's own first script.
  ipcMain.on('youtube:start', (event) => {
    const page = event.senderFrame?.url ?? '';
    try {
      event.returnValue = event.sender.session === session && isSwayPage(page) ? start(page, event.sender) : NOTHING;
    } catch (error) {
      // Without any answer the page would wait for ever.
      event.returnValue = NOTHING;
      throw error;
    }
  });

  function start(page: string, contents: WebContents): PageStart {
    const wanted = settings.get().page;
    const { scripts, css } = blocker.forPage(page);
    return {
      scripts: [scripts, wanted.cleanLinks && own.cleanLinks, wanted.keepPlaying && own.keepPlaying].filter(Boolean).join('\n'),
      css,
      buttons: { downloadButtons: wanted.downloadButtons, thumbnailButtons: wanted.thumbnailButtons },
      colors: appearance.forPage(page),
      full: BrowserWindow.getAllWindows().some((window) => window.isFullScreen() && window.contentView.children.some((view) => view instanceof WebContentsView && view.webContents === contents)),
    };
  }
}
