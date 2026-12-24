// SwayDown's window for downloads on a phone: what this video can be saved as, the downloads, and their settings.

import { render } from 'preact';
import '../../../packages/window/src/theme.css';
import '../../../packages/window/src/panel.css';
import './window.css';
import { Switch } from '../../../packages/window/src/parts.tsx';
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
  const { switches, versions, hidden } = state;
  const some = (inBar: boolean) =>
    switches.filter((one) => one.inBar === inBar).map(({ key, title, why, on }) => <Switch key={key} name={title} about={why ?? undefined} on={on} change={(wanted) => sway.setSwitch(key, wanted)} />);
  return (
    <div class="section" role="tabpanel" aria-labelledby="tab-settings">
      <LookSettings look={state.settings.look} picker={false} />

      <h2>Downloads</h2>
      <DownloadSettings state={state} />

      <h2>What SwayDown adds</h2>
      {some(false)}

      <h2>YouTube's bar at the bottom</h2>
      {some(true)}

      <h2>Hide anything else</h2>
      <p>Point at something on YouTube that you never want to see again.</p>
      <div class="setting">
        <button class="plain" onClick={() => sway.pickToHide()}>
          Hide something on the page
        </button>
      </div>
      {hidden.map((rule) => (
        <div class="setting" key={rule}>
          <small class="path">{rule.slice(rule.indexOf('##') + 2)}</small>
          <button class="plain" onClick={() => sway.showAgain(rule)}>
            Show again
          </button>
        </div>
      ))}
      {versions.blocker && (
        <div class="setting">
          <span>
            <b>uBlock Origin</b>
            <small>Its lists update by themselves. Everything else is in its own settings.</small>
          </span>
          <button class="plain" onClick={() => sway.openBlocker()}>
            Open
          </button>
        </div>
      )}

      <h2>About SwayDown</h2>
      <p>
        Version {versions.app}, free software under the GPL 3. Built with Firefox's engine {versions.engine}
        {versions.blocker && `, uBlock Origin ${versions.blocker}`}, yt-dlp and FFmpeg. It has nothing to do with YouTube or Google.
      </p>
      <DownloaderVersion version={versions.downloader} />
      <div class="setting">
        <span>
          <b>Links and details</b>
          <small>Let SwayDown open YouTube links from other apps, and see what happened when something does not work.</small>
        </span>
        <button class="plain" onClick={() => sway.openDetails()}>
          Open
        </button>
      </div>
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
