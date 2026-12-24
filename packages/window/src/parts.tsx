// Controls used in more than one place.

import type { ComponentChildren } from 'preact';
import { sway, usePicked } from './sway.ts';

export function Switch({ name, about, on, change }: { name: string; about?: string; on: boolean; change: (on: boolean) => unknown }) {
  const [shown, pick] = usePicked(on, change);
  return (
    <label class="setting">
      <span>
        <b>{name}</b>
        {about && <small>{about}</small>}
      </span>
      <input type="checkbox" role="switch" checked={shown} onChange={(event) => pick(event.currentTarget.checked)} />
    </label>
  );
}

export function Pick<Value extends string | number>({ name, about, value, options, change }: {
  name: string;
  about?: string;
  value: Value;
  options: [value: Value, label: string][];
  change: (value: Value) => unknown;
}) {
  const [shown, pick] = usePicked(value, change);
  return (
    <label class="setting">
      <span>
        <b>{name}</b>
        {about && <small>{about}</small>}
      </span>
      <select value={shown} onChange={(event) => pick(options[event.currentTarget.selectedIndex]![0])}>
        {options.map(([option, label]) => (
          <option key={option} value={option}>
            {label}
          </option>
        ))}
      </select>
    </label>
  );
}

/** One of several things that can each be on or off. */
export function Tick({ name, about, on, change }: { name: string; about?: string; on: boolean; change: (on: boolean) => unknown }) {
  const [shown, pick] = usePicked(on, change);
  return (
    <label class="choice">
      <input type="checkbox" checked={shown} onChange={(event) => pick(event.currentTarget.checked)} />
      <span class="what">
        {name}
        {about && <small>{about}</small>}
      </span>
    </label>
  );
}

/** The foot of the first section: where things go, and the button that sends them there. */
export function SaveBar({ folder, disabled, save, children }: { folder: string; disabled: boolean; save: () => void; children: ComponentChildren }) {
  return (
    <div class="foot">
      <div class="to">
        <span>
          Saves to <span class="path">{folder}</span>
        </span>
        <button class="word" onClick={() => sway.chooseDownloadFolder()}>
          Change folder
        </button>
      </div>
      <button class="main" disabled={disabled} onClick={save}>
        {children}
      </button>
    </div>
  );
}
