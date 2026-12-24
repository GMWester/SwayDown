// Everything else a person can change, and where their data is.

import { useState } from 'preact/hooks';
import type { AppState } from '../../shared/contract.ts';
import { Pick, Switch } from '../../../../../packages/window/src/parts.tsx';
import { sway } from '../sway.ts';
import { LookSettings } from './look.tsx';

export function SettingsSection({ state }: { state: AppState }) {
  const { settings, places, versions } = state;
  const { page, background, downloads } = settings;
  const change = sway.changeSettings;
  return (
    <div class="section" role="tabpanel" aria-labelledby="tab-settings">
      <LookSettings look={settings.look} />

      <h2>Downloads</h2>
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
        about="Smaller files need a newer computer to play smoothly."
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

      <h2>On YouTube</h2>
      <Switch name="Download button under videos" on={page.downloadButtons} change={(downloadButtons) => change({ page: { downloadButtons } })} />
      <Switch name="Download button on thumbnails" on={page.thumbnailButtons} change={(thumbnailButtons) => change({ page: { thumbnailButtons } })} />
      <Switch name="Plain links" about="When you copy or share, without YouTube's trackers." on={page.cleanLinks} change={(cleanLinks) => change({ page: { cleanLinks } })} />
      <Switch name="Never ask if I'm still watching" on={page.keepPlaying} change={(keepPlaying) => change({ page: { keepPlaying } })} />

      <Switch
        name="Nothing but the video in full screen"
        about="Without the suggestions YouTube puts at the bottom edge. Scroll down to see them."
        on={page.plainFullScreen}
        change={(plainFullScreen) => change({ page: { plainFullScreen } })}
      />

      <h2>When you close the window</h2>
      <Switch
        name="Keep playing"
        about="A video that is playing goes on in the background."
        on={background.keepPlayingWhenClosed}
        change={(keepPlayingWhenClosed) => change({ background: { keepPlayingWhenClosed } })}
      />

      <h2>Your data</h2>
      <p>
        Everything SwayDown saves is in one folder:
        <span class="path">{places.data}</span>
      </p>
      <p style="margin-top: 8px">It holds your YouTube sign-in, so anyone who has a copy of it can use your account.</p>
      <div class="setting">
        <button class="plain" onClick={() => sway.openDataFolder()}>
          Open data folder
        </button>
      </div>

      <h2>About SwayDown</h2>
      <p>
        Version {versions.app}, free software under the GPL 3. Built with Chromium {versions.engine.split('.')[0]}, yt-dlp, FFmpeg, and the
        filter lists of uBlock Origin and EasyList. It has nothing to do with YouTube or Google.
      </p>
      <button class="word" onClick={() => sway.openNotice()}>
        Everything it is made of
      </button>
      <Downloader version={versions.downloader} />
    </div>
  );
}

function Downloader({ version }: { version: string }) {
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
