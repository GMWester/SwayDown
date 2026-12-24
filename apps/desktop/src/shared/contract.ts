// What SwayDown's own pages (the bar and the panel) are told, and what they may ask for.

import type { WindowActions, WindowState } from '../../../../packages/window/src/contract.ts';

export type Section = 'download' | 'downloads' | 'blocking' | 'settings';

export interface AppState extends WindowState {
  navigation: { back: boolean; forward: boolean; loading: boolean };
  /** Why YouTube is not on screen, when it is not. */
  trouble: 'offline' | 'unreachable' | null;
  /** Trying to get there again, after somebody asked for it. */
  connecting: boolean;
  /** Something the person should know, shown until they close it. */
  notice: { text: string; detail: string } | null;
  panel: Section | null;
  /** The saved video being watched, by its id. */
  playing: string | null;
  fullScreen: boolean;
  /** Nothing may show but the page or the video, not even the bar. */
  bare: boolean;
  blocking: {
    enabled: boolean;
    /** Requests stopped since SwayDown was opened. */
    blocked: number;
    lists: { id: string; title: string; about: string; on: boolean }[];
    ownRules: string;
    updatedAt: number | null;
  };
  places: { downloads: string; data: string; portable: boolean };
  versions: { app: string; engine: string; downloader: string };
}

export interface AppActions extends Omit<WindowActions, 'picture'> {
  back(): void;
  forward(): void;
  reload(): void;
  leaveFullScreen(): void;
  /** In full screen: the mouse touches the top edge, or has left it. */
  setAtTop(atTop: boolean): void;
  /** Makes YouTube's page bigger (1), smaller (-1), or as it was (0). */
  zoom(step: -1 | 0 | 1): void;
  /** Lets the video float on top of everything, or takes it back into the window. */
  popOut(): void;
  /** Loads the page that failed once more. */
  tryAgain(): void;
  closeNotice(): void;

  openPanel(section: Section): void;
  closePanel(): void;

  closePlayer(): void;
  /** Whether the saved video can be heard. */
  tellPlaying(playing: boolean): void;
  rememberPosition(id: string, seconds: number): void;
  /** Opens it in whatever program the person usually watches videos with. */
  openDownload(id: string): void;

  /** Lets somebody point at something on YouTube's page to hide it for good. */
  pickToHide(at?: { x: number; y: number }): void;

  openDataFolder(): void;
  /** Opens the list of everything SwayDown is made of, with the licences. */
  openNotice(): void;
  /** Fetches newer lists. False when none could be reached. */
  updateLists(): Promise<boolean>;
}

/** The address SwayDown's own pages are served from. Nothing else may send requests to the app. */
export const UI_ORIGIN = 'sway://ui/';
