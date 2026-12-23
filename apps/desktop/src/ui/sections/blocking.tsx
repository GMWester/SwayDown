// What gets blocked, and by which lists and rules.

import { useState } from 'preact/hooks';
import { ago } from '../../../../../packages/core/src/format.ts';
import type { AppState } from '../../shared/contract.ts';
import { Switch } from '../parts.tsx';
import { sway } from '../sway.ts';

export function BlockingSection({ state }: { state: AppState }) {
  const { blocking } = state;
  const [changed, setChanged] = useState(false);
  const change = (values: Parameters<typeof sway.changeSettings>[0]['blocking']) => {
    setChanged(true);
    void sway.changeSettings({ blocking: values ?? {} });
  };
  return (
    <div class="section" role="tabpanel" aria-labelledby="tab-blocking">
      <Switch
        name="Block ads and trackers"
        about={blocking.enabled ? `${blocking.blocked.toLocaleString('en')} stopped since you opened SwayDown` : 'YouTube shows its ads'}
        on={blocking.enabled}
        change={(enabled) => change({ enabled })}
      />
      {changed && (
        <div class="setting">
          <small>Reload the page to see the difference.</small>
          <button class="plain" onClick={() => (setChanged(false), void sway.reload())}>
            Reload
          </button>
        </div>
      )}
      <Lists blocking={blocking} change={(lists) => change({ lists: { ...state.settings.blocking.lists, ...lists } })} />
      <h2>Anything else</h2>
      <p>Point at something on YouTube you never want to see again, such as Shorts in the menu.</p>
      <div class="setting">
        <button class="plain" disabled={state.trouble !== null || state.playing !== null} onClick={() => sway.pickToHide()}>
          Hide something on the page
        </button>
      </div>
      <OwnRules rules={blocking.ownRules} save={(ownRules) => change({ ownRules })} />
    </div>
  );
}

function Lists({ blocking, change }: { blocking: AppState['blocking']; change: (lists: Record<string, boolean>) => void }) {
  const [said, setSaid] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const update = async () => {
    setBusy(true);
    const ok = await sway.updateLists().catch(() => false);
    setBusy(false);
    setSaid(ok ? null : 'The lists could not be reached. The ones you have stay in use.');
  };
  return (
    <>
      <h2>Lists</h2>
      <p>The same ones uBlock Origin uses. They update by themselves.</p>
      <div class="quiet" style="margin-top: 8px">
        {blocking.lists.map(({ id, title, about, on }) => (
          <label class="choice" key={id}>
            <input type="checkbox" checked={on} onChange={(event) => change({ [id]: event.currentTarget.checked })} />
            <span class="what">
              {title}
              <small>{about}</small>
            </span>
          </label>
        ))}
      </div>
      <div class="setting">
        <small>{said ?? (blocking.updatedAt ? `Updated ${ago(blocking.updatedAt)}` : 'As they came with SwayDown')}</small>
        <button class="plain" disabled={busy} onClick={update}>
          {busy ? 'Updating' : 'Update now'}
        </button>
      </div>
    </>
  );
}

function OwnRules({ rules, save }: { rules: string; save: (rules: string) => void }) {
  const [text, setText] = useState(rules);
  const [before, setBefore] = useState(rules);
  // Rules can also change elsewhere, by hiding something on the page.
  if (before !== rules) {
    setBefore(rules);
    setText(rules);
  }
  return (
    <>
      <h2 id="own-rules">Your own rules</h2>
      <p style="margin-bottom: 10px">One on each line, written the way uBlock Origin does.</p>
      <textarea aria-labelledby="own-rules" spellcheck={false} value={text} placeholder={'||example.com^\nwww.youtube.com###shorts-container'} onInput={(event) => setText(event.currentTarget.value)} />
      <div class="setting">
        <small />
        <button class="plain" disabled={text === rules} onClick={() => save(text)}>
          Save rules
        </button>
      </div>
    </>
  );
}
