// What the window for downloads and the background tell each other.

import type { WindowActions, WindowState } from '../../../packages/window/src/contract.ts';
import type { AppSwitch, Switches } from './messages.ts';

export type Section = 'download' | 'downloads' | 'settings';

export interface PhoneState extends WindowState {
  section: Section;
  switches: AppSwitch[];
  versions: { downloader: string } & Switches['versions'];
}

export interface PhoneActions extends WindowActions {
  show(section: Section): void;
  close(): void;
  setSwitch(key: string, on: boolean): void;
  openDetails(): void;
}

export interface FromWindow {
  id: number;
  do: string;
  values: unknown[];
}

export type ToWindow = { state: PhoneState } | { id: number; value: unknown } | { id: number; error: string };
