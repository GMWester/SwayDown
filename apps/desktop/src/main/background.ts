// Life without a window: playing on, downloading on, and an icon by the clock to get back.

import { join } from 'node:path';
import { app, dialog, Menu, nativeImage, Notification, Tray, type BrowserWindow, type MenuItemConstructorOptions } from 'electron';
import { onCloseAction } from './close-action.ts';

export type Order = 'toggle' | 'next' | 'pause';

export interface BackgroundOptions {
  window: BrowserWindow;
  /** Folder with the icon's pictures. */
  pictures: string;
  state(): { playing: boolean; downloading: boolean; keepPlayingWhenClosed: boolean; title: string };
  order(what: Order): void;
  show(): void;
  /** Says once where SwayDown went when its window closed. True if it still has to be said. */
  explain(): boolean;
}

export class Background {
  readonly #options: BackgroundOptions;
  #tray: Tray | null = null;
  #menu = '';
  #quitting = false;

  constructor(options: BackgroundOptions) {
    this.#options = options;
    app.on('before-quit', () => (this.#quitting = true));
    options.window.on('close', (event) => {
      if (this.#quitting) return;
      const { playing, downloading, keepPlayingWhenClosed } = options.state();
      const action = onCloseAction({ playing, downloading, keepPlayingWhenClosed, platform: process.platform });
      if (action === 'quit') return;
      event.preventDefault();
      if (action === 'ask') return void this.#ask();
      if (playing && !keepPlayingWhenClosed) options.order('pause');
      this.#hide();
    });
    options.window.on('show', () => {
      this.#tray?.destroy();
      this.#tray = null;
    });
  }

  /** Brings the icon's menu up to date. */
  update(): void {
    if (!this.#tray) return;
    const { playing, title } = this.#options.state();
    // On Linux a new menu closes the one somebody may have open, so only when something changed.
    const now = JSON.stringify([playing, title]);
    if (now === this.#menu) return;
    this.#menu = now;
    const { show, order } = this.#options;
    const items: MenuItemConstructorOptions[] = [
      { label: title || 'SwayDown', enabled: false },
      { label: 'Open SwayDown', click: show },
      { type: 'separator' },
      { label: playing ? 'Pause' : 'Play', click: () => order('toggle') },
      { label: 'Next', click: () => order('next') },
      { type: 'separator' },
      { label: 'Quit SwayDown', click: () => app.quit() },
    ];
    this.#tray.setContextMenu(Menu.buildFromTemplate(items));
    this.#tray.setToolTip(title || 'SwayDown');
  }

  #hide(): void {
    const { window, pictures, show } = this.#options;
    // A Mac leaves a black screen behind when a window goes while it fills the screen.
    if (window.isFullScreen()) {
      window.once('leave-full-screen', () => window.hide());
      window.setFullScreen(false);
    } else {
      window.hide();
    }
    this.#tray ??= new Tray(nativeImage.createFromPath(join(pictures, process.platform === 'darwin' ? 'trayTemplate.png' : 'tray.png')));
    this.#tray.on('click', () => {
      // On a Mac a click opens the menu.
      if (process.platform !== 'darwin') show();
    });
    this.#menu = '';
    this.update();
    if (this.#options.explain()) {
      new Notification({ title: 'SwayDown is still there', body: 'Open it again, or use its icon near the clock, to get back to it.' }).show();
    }
  }

  async #ask(): Promise<void> {
    const { response } = await dialog.showMessageBox(this.#options.window, {
      type: 'question',
      message: 'Downloads are still running',
      detail: 'They can go on without the window. If you stop them, SwayDown picks them up where they were next time.',
      buttons: ['Keep downloading', 'Stop and quit', 'Cancel'],
      defaultId: 0,
      cancelId: 2,
    });
    if (response === 0) this.#hide();
    if (response === 1) app.quit();
  }
}
