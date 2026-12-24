// SwayDown's window for downloads on a phone: what this video can be saved as, the downloads, and their settings.

import { render } from 'preact';
import '../../../packages/window/src/theme.css';
import '../../../packages/window/src/panel.css';
import './window.css';
import { DownloaderVersion, DownloadSettings } from '../../../packages/window/src/sections/download-settings.tsx';
import { DownloadsSection } from '../../../packages/window/src/sections/downloads.tsx';
import { LookSettings } from '../../../packages/window/src/sections/look.tsx';
import { isAboutPlaylist, SubjectSection } from '../../../packages/window/src/sections/subject.tsx';
import { sway as asked, useAppState, type Answered } from '../../../packages/window/src/sway.ts';
import type { WindowState } from '../../../packages/window/src/contract.ts';
import browser from './browser.ts';
import type { FromWindow, PhoneActions, PhoneState, Section, ToWindow } from './window-messages.ts';

// The line to the background, in the form the shared parts know.
const line = browser.runtime.connect<FromWindow, ToWindow>({ name: 'window' });
const waiting = new Map<number, { done(value: unknown): void; failed(problem: Error): void }>();
const listeners = new Set<(state: WindowState) => void>();
let last = 0;
let first: (state: PhoneState) => void = () => {};
const begun = new Promise<PhoneState>((done) => (first = done));
line.onMessage.addListener((message) => {
  if ('state' in message) {
    first(message.state);
    for (const listener of listeners) listener(message.state);
    return;
  }
  const one = waiting.get(message.id);
  waiting.delete(message.id);
  if ('error' in message) one?.failed(new Error(message.error));
  else one?.done(message.value);
});
window.sway = {
  do: (name, ...values) =>
    new Promise((done, failed) => {
      const id = (last += 1);
      waiting.set(id, { done, failed });
      line.postMessage({ id, do: name, values });
    }),
  state: () => begun as Promise<never>,
  onState: (listener) => void listeners.add(listener as (state: WindowState) => void),
  onOrder: () => () => {},
};
const sway = asked as unknown as Answered<PhoneActions>;

const SECTIONS: { id: Section; name: string; show: (props: { state: PhoneState }) => preact.JSX.Element }[] = [
  { id: 'download', name: 'This video', show: SubjectSection },
  { id: 'downloads', name: 'Downloads', show: DownloadsSection },
  { id: 'settings', name: 'Settings', show: SettingsSection },
];

function SettingsSection({ state }: { state: PhoneState }) {
  return (
    <div class="section" role="tabpanel" aria-labelledby="tab-settings">
      <LookSettings look={state.settings.look} picker={false} />

      <h2>Downloads</h2>
      <DownloadSettings state={state} />
      <DownloaderVersion version={state.versions.downloader} />
    </div>
  );
}

function Window() {
  const state = useAppState<PhoneState>();
  if (!state) return null;
  const current = SECTIONS.find(({ id }) => id === state.section)!;
  return (
    <div class="panel open">
      <nav>
        <div role="tablist" aria-label="SwayDown" style="display: contents">
          {SECTIONS.map(({ id, name }) => (
            <button key={id} id={`tab-${id}`} role="tab" aria-selected={id === current.id} onClick={() => sway.show(id)}>
              {id === 'download' && isAboutPlaylist(state) ? 'This playlist' : name}
            </button>
          ))}
        </div>
      </nav>
      <current.show state={state} />
    </div>
  );
}

render(<Window />, document.body);
