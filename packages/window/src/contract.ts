// What the window for downloads is told, and what it may ask for, on a computer and on a phone.

import type { Problem } from '../../core/src/problems.ts';
import type { Preferences, Settings, SettingsChange } from '../../core/src/settings.ts';
import type { Choice } from '../../core/src/video-options.ts';
import type { DownloadItem } from '../../downloads/src/queue.ts';
import type { Subject } from '../../downloads/src/service.ts';

export type { Subject } from '../../downloads/src/service.ts';

export interface WindowState {
  /** The system's short name, such as "win32" or "android". */
  platform: string;
  /** Whether the page is dark, by the theme or by YouTube's own choice. */
  dark: boolean;
  /** The theme's colours for SwayDown's own parts. Null for the ones they come with. */
  colors: Record<string, string> | null;
  /** What the page on screen is about, if it can be downloaded. */
  onScreen: 'video' | 'playlist' | null;
  /** What the first section is about. */
  subject: Subject;
  /** Newest first. */
  downloads: DownloadItem[];
  /** Why the waiting downloads are not being started, when YouTube wants a break. */
  paused: Problem | null;
  /** How many would go on if somebody said so. */
  heldUp: number;
  settings: Settings;
  /** Where finished videos go, in words. */
  places: { downloads: string };
}

export interface WindowActions {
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
  /** Plays it in the app, in YouTube's place. */
  watchDownload(id: string): Promise<void>;
  /** Shows the file in its folder. On a phone it is handed to another app instead. */
  showDownload(id: string): void;
  /** The picture of a saved video, for pages that cannot read files. */
  picture(id: string): Promise<string | null>;
  changeSettings(change: SettingsChange): void;
  chooseDownloadFolder(): Promise<void>;
  updateDownloader(): Promise<'updated' | 'current' | 'failed'>;
}
