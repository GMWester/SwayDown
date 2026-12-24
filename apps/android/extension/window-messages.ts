// What the window for downloads and the background tell each other.

import type { WindowActions, WindowState } from '../../../packages/window/src/contract.ts';
import type { AppSwitch, Switches } from './messages.ts';

export type Section = 'download' | 'downloads' | 'settings';

export interface PhoneState extends WindowState {
  section: Section;
  switches: AppSwitch[];
  /** Rules for what somebody has hidden on YouTube. */
  hidden: string[];
  versions: { downloader: string } & Switches['versions'];
}

export interface PhoneActions extends WindowActions {
  show(section: Section): void;
  close(): void;
  setSwitch(key: string, on: boolean): void;
  openDetails(): void;
  /** uBlock Origin's own settings. */
  openBlocker(): void;
  pickToHide(): void;
  showAgain(rule: string): Promise<void>;
}

export interface FromWindow {
  id: number;
  do: string;
  values: unknown[];
}

export type ToWindow = { state: PhoneState } | { id: number; value: unknown } | { id: number; error: string };
