// What SwayDown's own pages (the bar and the panel) are told, and what they may ask for.

import type { Problem } from '../../../../packages/core/src/problems.ts';
import type { Settings, SettingsChange } from '../../../../packages/core/src/settings.ts';
import type { Choice, VideoOptions } from '../../../../packages/core/src/video-options.ts';
import type { DownloadItem } from '../main/downloads/queue.ts';

export type Section = 'download' | 'downloads' | 'blocking' | 'settings';

/** What the Download section is about. */
export type Subject =
  | { state: 'none' }
  | { state: 'looking' }
  | { state: 'video'; options: VideoOptions; choice: Choice; usesAccount: boolean }
  | { state: 'problem'; problem: Problem };

export interface AppState {
  platform: string;
  /** Follows YouTube's own light or dark theme. */
  dark: boolean;
  navigation: { back: boolean; forward: boolean; loading: boolean };
  /** Why YouTube is not on screen, when it is not. */
  trouble: 'offline' | 'unreachable' | null;
  /** Something the person should know, shown until they close it. */
  notice: { text: string; detail: string } | null;
  panel: Section | null;
  subject: Subject;
  /** Newest first. */
  downloads: DownloadItem[];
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
  /** Loads the page that failed once more. */
  tryAgain(): void;
  closeNotice(): void;

  openPanel(section: Section): void;
  closePanel(): void;

  /** Finds out again what the video can be saved as, this time through the person's account. */
  lookWithAccount(): void;
  download(choice: Choice): void;
  stopDownload(id: string): void;
  retryDownload(id: string, useAccount?: boolean): void;
  forgetDownload(id: string): Promise<void>;
  watchDownload(id: string): void;
  showDownload(id: string): void;

  changeSettings(change: SettingsChange): void;
  chooseDownloadFolder(): Promise<void>;
  openDataFolder(): void;
  /** Fetches newer lists. False when none could be reached. */
  updateLists(): Promise<boolean>;
  updateDownloader(): Promise<'updated' | 'current' | 'failed'>;
}

/** The address SwayDown's own pages are served from. Nothing else may send requests to the app. */
export const UI_ORIGIN = 'sway://ui/';
