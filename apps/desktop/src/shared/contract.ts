// What SwayDown's own pages (the bar and the panel) are told, and what they may ask for.

import type { Problem } from '../../../../packages/core/src/problems.ts';
import type { Preferences, Settings, SettingsChange } from '../../../../packages/core/src/settings.ts';
import type { Choice, VideoOptions } from '../../../../packages/core/src/video-options.ts';
import type { Playlist } from '../main/downloads/downloader.ts';
import type { DownloadItem } from '../main/downloads/queue.ts';

export type Section = 'download' | 'downloads' | 'blocking' | 'settings';

/** What the first section of the panel is about. */
export type Subject =
  | { state: 'none' }
  | { state: 'looking'; at: 'video' | 'playlist' }
  | { state: 'video'; options: VideoOptions; choice: Choice; usesAccount: boolean; playlistId: string | null }
  | { state: 'playlist'; id: string; playlist: Playlist; wishes: Preferences; usesAccount: boolean }
  | { state: 'problem'; at: 'video' | 'playlist'; problem: Problem };

export interface AppState {
  platform: string;
  /** Whether the page is dark, by the theme or by YouTube's own choice. */
  dark: boolean;
  /** The theme's colours for the bar and the panel. Null for the ones they come with. */
  colors: Record<string, string> | null;
  navigation: { back: boolean; forward: boolean; loading: boolean };
  /** What the page on screen is about, if it can be downloaded. */
  onScreen: 'video' | 'playlist' | null;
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
  subject: Subject;
  /** Newest first. */
  downloads: DownloadItem[];
  /** Why the waiting downloads are not being started, when YouTube wants a break. */
  paused: Problem | null;
  /** How many would go on if somebody said so. */
  heldUp: number;
  blocking: {
    enabled: boolean;
    /** Requests stopped since SwayDown was opened. */
    blocked: number;
    lists: { id: string; title: string; about: string; on: boolean }[];
    ownRules: string;
    updatedAt: number | null;
  };
  settings: Settings;
  places: { downloads: string; data: string; portable: boolean };
  versions: { app: string; engine: string; downloader: string };
}

export interface AppActions {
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

  /** Shows what an address can be saved as, or the page on screen. */
  look(address?: string): void;
  lookAgain(): void;
  /** Looks again, this time through the person's account. */
  lookWithAccount(): void;
  download(choice: Choice): void;
  /** Saves these videos of the playlist on show, given by their places in it. */
  downloadPlaylist(places: number[], wishes: Preferences): void;
  stopDownload(id: string): void;
  stopAllDownloads(): void;
  goOnDownloading(): void;
  retryDownload(id: string, useAccount?: boolean): void;
  forgetDownload(id: string): Promise<void>;
  /** Plays it in the window, in YouTube's place. */
  watchDownload(id: string): Promise<void>;
  closePlayer(): void;
  /** Whether the saved video can be heard. */
  tellPlaying(playing: boolean): void;
  rememberPosition(id: string, seconds: number): void;
  /** Opens it in whatever program the person usually watches videos with. */
  openDownload(id: string): void;
  showDownload(id: string): void;

  /** Lets somebody point at something on YouTube's page to hide it for good. */
  pickToHide(at?: { x: number; y: number }): void;

  changeSettings(change: SettingsChange): void;
  chooseDownloadFolder(): Promise<void>;
  openDataFolder(): void;
  /** Opens the list of everything SwayDown is made of, with the licences. */
  openNotice(): void;
  /** Fetches newer lists. False when none could be reached. */
  updateLists(): Promise<boolean>;
  updateDownloader(): Promise<'updated' | 'current' | 'failed'>;
}

/** The address SwayDown's own pages are served from. Nothing else may send requests to the app. */
export const UI_ORIGIN = 'sway://ui/';
