// Everything else a person can change, and where their data is.

import type { AppState } from '../../shared/contract.ts';
import { Switch } from '../../../../../packages/window/src/parts.tsx';
import { DownloaderVersion, DownloadSettings } from '../../../../../packages/window/src/sections/download-settings.tsx';
import { LookSettings } from '../../../../../packages/window/src/sections/look.tsx';
import { sway } from '../sway.ts';

export function SettingsSection({ state }: { state: AppState }) {
  const { settings, places, versions } = state;
  const { page, background } = settings;
  const change = sway.changeSettings;
  return (
    <div class="section" role="tabpanel" aria-labelledby="tab-settings">
      <LookSettings look={settings.look} />

      <h2>Downloads</h2>
      <DownloadSettings state={state} />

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
      <DownloaderVersion version={versions.downloader} />
    </div>
  );
}
