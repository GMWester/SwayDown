// The window: SwayDown's bar on top, YouTube below it.

import { join } from 'node:path';
import { BrowserWindow, nativeTheme, net, screen, WebContentsView, type Rectangle, type Session } from 'electron';
import { UI_ORIGIN, type AppState, type Section } from '../shared/contract.ts';
import { guard } from './guard.ts';
import type { SettingsStore } from './settings-store.ts';
import { watchSignIn } from './sign-in.ts';

export const BAR_HEIGHT = 44;
export const PANEL_WIDTH = 408;
/** How long the panel takes to slide away. */
const PANEL_LEAVES = 170;
export const HOME = 'https://www.youtube.com/';

const OFFLINE_ERRORS = new Set([-7, -21, -105, -106, -109, -118, -137]);
/** A connection that has just returned often needs a few seconds before anything gets through. */
const TRIES = 8;
const BETWEEN_TRIES = 700;
const CANCELLED = -3;

/** YouTube's own two. */
const COLORS = {
  dark: { background: '#0f0f0f', symbols: '#f1f1f1' },
  light: { background: '#ffffff', symbols: '#0f0f0f' },
};

/** The colours of a theme, as far as the window itself needs them. */
export interface WindowColors {
  dark: boolean;
  background: string;
  symbols: string;
}

export interface MainWindowOptions {
  session: Session;
  settings: SettingsStore;
  /** Folder with the built preload scripts. */
  preloads: string;
  /** The theme's colours, or null to go along with YouTube's. */
  colors(): WindowColors | null;
  openOutside(url: string): void;
  /** Called whenever something the bar shows has changed. */
  onChange(): void;
  /** Called with the address whenever YouTube shows another page. */
  onPage(address: string): void;
}

export class MainWindow {
  readonly window: BrowserWindow;
  readonly youtube: WebContentsView;
  readonly panel: WebContentsView;
  readonly #options: MainWindowOptions;
  #section: Section | null = null;
  #panelLeaving: NodeJS.Timeout | undefined;
  #dark = nativeTheme.shouldUseDarkColors;
  #trouble: AppState['trouble'] = null;
  #notice: AppState['notice'] = null;
  #failedAddress = HOME;
  #triesLeft = 0;
  #videoFillsWindow = false;
  /** In full screen the bar stays away until the mouse touches the top edge. */
  #barWanted = false;
  /** The saved video being watched in YouTube's place, by its id. */
  #playing: string | null = null;

  constructor(options: MainWindowOptions) {
    this.#options = options;
    const colors = this.#colors();
    const mac = process.platform === 'darwin';
    const ownPages = { preload: join(options.preloads, 'ui.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false };
    this.window = new BrowserWindow({
      ...this.#savedPlace(),
      minWidth: 560,
      minHeight: 400,
      show: false,
      title: 'SwayDown',
      backgroundColor: colors.background,
      titleBarStyle: mac ? 'hiddenInset' : 'hidden',
      ...(mac
        ? { trafficLightPosition: { x: 14, y: 14 } }
        : { titleBarOverlay: { color: colors.background, symbolColor: colors.symbols, height: BAR_HEIGHT } }),
      webPreferences: {
        ...ownPages,
        // For the player: go on when nobody looks, start when told to, and let somebody pick a language.
        backgroundThrottling: false,
        autoplayPolicy: 'no-user-gesture-required',
        enableBlinkFeatures: 'AudioVideoTracks',
      },
    });
    this.window.setMenuBarVisibility(false);
    if (options.settings.get().window.maximized) this.window.maximize();

    const pages = {
      session: options.session,
      preload: join(options.preloads, 'youtube.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      // For pages within the page, such as the live chat. They get no more rights than any other page.
      nodeIntegrationInSubFrames: true,
      // A hidden or covered window must not slow the video down.
      backgroundThrottling: false,
    };
    this.youtube = new WebContentsView({ webPreferences: pages });
    this.youtube.setBackgroundColor(colors.background);
    this.window.contentView.addChildView(this.youtube);

    this.panel = new WebContentsView({ webPreferences: ownPages });
    this.panel.setBackgroundColor('#00000000');
    this.panel.setVisible(false);
    this.window.contentView.addChildView(this.panel);

    guard(this.youtube.webContents, options.openOutside, {
      autoHideMenuBar: true,
      backgroundColor: colors.background,
      webPreferences: pages,
    });
    this.#followYouTube();
    this.#followWindow();
    this.#layOut();
  }

  async open(): Promise<void> {
    this.window.once('ready-to-show', () => this.window.show());
    await Promise.all([
      this.window.loadURL(`${UI_ORIGIN}bar.html`),
      this.panel.webContents.loadURL(`${UI_ORIGIN}panel.html`),
    ]);
    this.go(HOME);
  }

  go(address: string): void {
    if (this.window.isDestroyed()) return;
    // A failed load is reported through did-fail-load.
    void this.youtube.webContents.loadURL(address).catch(() => {});
  }

  show(): void {
    if (this.window.isDestroyed()) return;
    if (this.window.isMinimized()) this.window.restore();
    this.window.show();
    this.window.focus();
  }

  tryAgain(): void {
    this.#triesLeft = TRIES;
    this.go(this.#failedAddress);
    this.#options.onChange();
  }

  get playing(): string | null {
    return this.#playing;
  }

  /** The mouse is at the top edge of the screen, or has left it. */
  setAtTop(atTop: boolean): void {
    if (this.#barWanted === atTop) return;
    this.#barWanted = atTop;
    if (this.window.isFullScreen()) this.#layOut();
  }

  leaveFullScreen(): void {
    this.window.setFullScreen(false);
  }

  /** Whether there is nothing on the screen but the page or the video. */
  get #bare(): boolean {
    return this.#videoFillsWindow || (this.window.isFullScreen() && !this.#barWanted && !this.#section);
  }

  /** Shows a saved video in YouTube's place. */
  play(id: string, title: string): void {
    this.#playing = id;
    // Two videos at once help nobody.
    this.youtube.webContents.send('youtube:order', 'pause');
    this.window.setTitle(title);
    this.closePanel();
    this.#arrange();
    this.window.webContents.focus();
  }

  stopPlaying(): void {
    if (!this.#playing) return;
    this.#playing = null;
    this.window.setTitle(this.youtube.webContents.getTitle() || 'SwayDown');
    this.#arrange();
    this.#front.focus();
  }

  /** What fills the window: YouTube, or SwayDown's own page behind it. */
  get #front() {
    return this.#trouble || this.#playing ? this.window.webContents : this.youtube.webContents;
  }

  #arrange(): void {
    this.youtube.setVisible(!this.#trouble && !this.#playing);
    this.#options.onChange();
  }

  openPanel(section: Section): void {
    clearTimeout(this.#panelLeaving);
    this.#section = section;
    this.panel.setVisible(!this.#videoFillsWindow);
    this.panel.webContents.focus();
    this.#layOut();
  }

  closePanel(): void {
    if (!this.#section) return;
    this.#section = null;
    this.#layOut();
    this.#panelLeaving = setTimeout(() => {
      if (this.window.isDestroyed()) return;
      this.panel.setVisible(false);
      this.#front.focus();
    }, PANEL_LEAVES);
  }

  setNotice(notice: AppState['notice']): void {
    this.#notice = notice;
    this.#options.onChange();
  }

  /** YouTube says whether it is dark. */
  setDark(dark: boolean): void {
    if (dark === this.#dark) return;
    this.#dark = dark;
    this.paint();
  }

  /** Puts the current colours on the window itself. */
  paint(): void {
    const { background, symbols } = this.#colors();
    this.window.setBackgroundColor(background);
    this.youtube.setBackgroundColor(background);
    if (process.platform !== 'darwin') {
      this.window.setTitleBarOverlay({ color: background, symbolColor: symbols, height: BAR_HEIGHT });
    }
    this.#options.onChange();
  }

  state(): Pick<AppState, 'dark' | 'navigation' | 'trouble' | 'connecting' | 'notice' | 'panel' | 'playing' | 'fullScreen' | 'bare'> {
    const { webContents } = this.youtube;
    return {
      dark: this.#colors().dark,
      navigation: {
        back: this.#playing !== null || webContents.navigationHistory.canGoBack(),
        forward: this.#playing === null && webContents.navigationHistory.canGoForward(),
        loading: webContents.isLoadingMainFrame(),
      },
      trouble: this.#trouble,
      connecting: this.#triesLeft > 0,
      notice: this.#notice,
      panel: this.#section,
      playing: this.#playing,
      fullScreen: this.window.isFullScreen(),
      bare: this.#bare,
    };
  }

  #followYouTube(): void {
    const { webContents } = this.youtube;
    /** YouTube's page can still have news when the window is already gone. */
    const whileOpen = <News extends unknown[]>(hear: (...news: News) => void) => (...news: News) => {
      if (!this.window.isDestroyed()) hear(...news);
    };
    const changed = whileOpen(() => this.#options.onChange());
    webContents.on('did-start-loading', changed);
    webContents.on('did-stop-loading', changed);
    webContents.on('did-navigate-in-page', whileOpen((_event: unknown, address: string, isMainFrame: boolean) => {
      if (isMainFrame) this.#options.onPage(address);
      changed();
    }));
    webContents.on('page-title-updated', whileOpen((_event: unknown, title: string) => {
      if (!this.#playing) this.window.setTitle(title || 'SwayDown');
    }));
    webContents.on('did-navigate', whileOpen((_event: unknown, address: string) => {
      this.#options.onPage(address);
      this.#triesLeft = 0;
      this.#setTrouble(net.isOnline() ? null : 'offline');
    }));
    webContents.on('did-fail-load', whileOpen((_event: unknown, code: number, _description: string, address: string, isMainFrame: boolean) => {
      if (!isMainFrame || code === CANCELLED) return;
      this.#failedAddress = address || HOME;
      if (this.#triesLeft > 0 && OFFLINE_ERRORS.has(code)) {
        this.#triesLeft -= 1;
        if (this.#triesLeft) setTimeout(() => this.#triesLeft && this.go(this.#failedAddress), BETWEEN_TRIES);
      } else {
        this.#triesLeft = 0;
      }
      this.#setTrouble(OFFLINE_ERRORS.has(code) || !net.isOnline() ? 'offline' : 'unreachable');
    }));
    // The engine makes the window full screen by itself; the bar and the panel have to get out of the way.
    for (const contents of [webContents, this.window.webContents]) {
      contents.on('enter-html-full-screen', () => this.#fill(true));
      contents.on('leave-html-full-screen', () => this.#fill(false));
    }

    watchSignIn(webContents, this.#options.session, () =>
      this.setNotice({
        text: 'Google refused the sign-in',
        detail:
          'Google sometimes does this in apps. Waiting a while often helps. Everything else in SwayDown works without signing in.',
      }),
    );
  }

  #followWindow(): void {
    const { window } = this;
    window.on('resize', () => this.#layOut());
    // The pages do not end with the window by themselves. They would go on, sound and all, until
    // SwayDown has put its downloads away.
    window.on('closed', () => {
      for (const { webContents } of [this.youtube, this.panel]) {
        if (webContents && !webContents.isDestroyed()) webContents.close();
      }
    });
    for (const event of ['enter-full-screen', 'leave-full-screen'] as const) {
      window.on(event as 'enter-full-screen', () => {
        this.#barWanted = false;
        // Scroll bars are an edge too.
        this.youtube.webContents.send('youtube:full', window.isFullScreen());
        this.#layOut();
      });
    }

    let waiting: NodeJS.Timeout | undefined;
    const save = () => {
      clearTimeout(waiting);
      if (window.isDestroyed() || window.isFullScreen()) return;
      this.#options.settings.update({ window: { ...window.getNormalBounds(), maximized: window.isMaximized() } });
    };
    const saveSoon = () => {
      clearTimeout(waiting);
      waiting = setTimeout(save, 400);
    };
    for (const event of ['resize', 'move', 'maximize', 'unmaximize'] as const) window.on(event as 'resize', saveSoon);
    window.on('close', save);
  }

  #setTrouble(trouble: AppState['trouble']): void {
    this.#trouble = trouble;
    this.#arrange();
  }

  #fill(fills: boolean): void {
    this.#videoFillsWindow = fills;
    this.panel.setVisible(!fills && this.#section !== null);
    this.#layOut();
  }

  #layOut(): void {
    if (this.window.isDestroyed()) return;
    const [width = 0, height = 0] = this.window.getContentSize();
    const top = this.#bare ? 0 : BAR_HEIGHT;
    // At 125 or 150 % the sizes do not come out even, and rounding down would leave a line of
    // background at the right and at the bottom. A little too big is simply cut off.
    const spare = this.window.isFullScreen() ? 1 : 0;
    this.youtube.setBounds({ x: 0, y: top, width: width + spare, height: Math.max(0, height - top) + spare });
    const panel = Math.min(PANEL_WIDTH, width);
    this.panel.setBounds({ x: width - panel, y: BAR_HEIGHT, width: panel + spare, height: Math.max(0, height - BAR_HEIGHT) + spare });
    this.#options.onChange();
  }

  #colors(): WindowColors {
    return this.#options.colors() ?? { dark: this.#dark, ...(this.#dark ? COLORS.dark : COLORS.light) };
  }

  /** Where the window was, unless that screen is no longer there. */
  #savedPlace(): Partial<Rectangle> {
    const { width, height, x, y } = this.#options.settings.get().window;
    if (x === null || y === null) return { width, height };
    const seen = screen.getAllDisplays().some(({ workArea: area }) => {
      const across = Math.min(x + width, area.x + area.width) - Math.max(x, area.x);
      const down = Math.min(y + height, area.y + area.height) - Math.max(y, area.y);
      return across > 100 && down > 50 && y >= area.y - 10;
    });
    return seen ? { width, height, x, y } : { width, height };
  }
}
