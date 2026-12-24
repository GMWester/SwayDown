// What a person can change about downloads.

import { useState } from 'preact/hooks';
import type { WindowState } from '../contract.ts';
import { Pick, Switch } from '../parts.tsx';
import { sway } from '../sway.ts';

export function DownloadSettings({ state: { settings, places, platform } }: { state: WindowState }) {
  const { downloads } = settings;
  const change = sway.changeSettings;
  return (
    <>
      <div class="setting">
        <span>
          <b>Save everything to</b>
          <small class="path">{places.downloads}</small>
        </span>
        <button class="plain" onClick={() => sway.chooseDownloadFolder()}>
          Change
        </button>
      </div>
      <Switch name="A folder for each playlist" on={downloads.playlistFolders} change={(playlistFolders) => change({ downloads: { playlistFolders } })} />
      <Pick
        name="Kind of file"
        about={`Smaller files need a newer ${platform === 'android' ? 'phone' : 'computer'} to play smoothly.`}
        value={downloads.prefer}
        options={[['smallest', 'Smallest'], ['compatible', 'Plays everywhere']]}
        change={(prefer) => change({ downloads: { prefer } })}
      />
      <Pick
        name="Downloads at the same time"
        value={downloads.atOnce}
        options={[[1, '1'], [2, '2'], [3, '3'], [4, '4']]}
        change={(atOnce) => change({ downloads: { atOnce } })}
      />
    </>
  );
}

export function DownloaderVersion({ version }: { version: string }) {
  const [said, setSaid] = useState('Updates itself when YouTube changes.');
  const [busy, setBusy] = useState(false);
  const look = async () => {
    setBusy(true);
    const result = await sway.updateDownloader().catch(() => 'failed' as const);
    setBusy(false);
    setSaid({ updated: 'Updated just now.', current: 'This is the newest one.', failed: 'Could not look for a newer one. This one stays in use.' }[result]);
  };
  return (
    <div class="setting">
      <span>
        <b>
          Downloader <span>{version}</span>
        </b>
        <small>{said}</small>
      </span>
      <button class="plain" disabled={busy} onClick={look}>
        {busy ? 'Looking' : 'Update'}
      </button>
    </div>
  );
}
