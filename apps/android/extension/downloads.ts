// SwayDown's downloads on the phone: the same ones as on the computer, run in the extension's background.

import { changeSettings, repairSettings, type Settings, type SettingsChange } from '../../../packages/core/src/settings.ts';
import { asText } from '../../../packages/downloads/src/host.ts';
import { Downloads } from '../../../packages/downloads/src/service.ts';
import { appHost, type AppHost } from './host.ts';

export interface PhoneDownloads {
  host: AppHost;
  downloads: Downloads;
  settings: SettingsFile;
}

/** The choices about downloads. The app's switches are kept by the app itself. */
export class SettingsFile {
  readonly #save: (text: string) => Promise<void>;
  readonly #listeners = new Set<() => void>();
  #settings: Settings;

  static async open(host: AppHost, file: string): Promise<SettingsFile> {
    let raw: unknown = null;
    try {
      raw = JSON.parse((await host.files.read(file)) ?? 'null');
    } catch {
      // Whatever can't be read becomes the default.
    }
    return new SettingsFile(repairSettings(raw), (text) => host.files.save(file, text));
  }

  private constructor(settings: Settings, save: (text: string) => Promise<void>) {
    this.#settings = settings;
    this.#save = save;
  }

  get(): Settings {
    return this.#settings;
  }

  update(change: SettingsChange): void {
    this.#settings = changeSettings(this.#settings, change);
    this.#save(asText(this.#settings)).catch((error: unknown) => console.error('The settings could not be saved:', error));
    for (const listener of this.#listeners) listener();
  }

  onChange(listener: () => void): void {
    this.#listeners.add(listener);
  }
}

export async function openDownloads(onChange: () => void): Promise<PhoneDownloads> {
  const host = appHost();
  const { home, usualFolder, downloader, playsAv1 } = await host.about();
  await host.files.makeFolder(home);
  const settings = await SettingsFile.open(host, host.join(home, 'settings.json'));
  const downloads = await Downloads.open({
    host,
    dataFolder: home,
    bundled: downloader,
    // The downloader comes as one file here, for any Python. Unpacked it starts three times as fast.
    packing: { archive: 'yt-dlp', program: '__main__.py', unpack: (archive, folder) => host.unpack(archive, folder) },
    settings,
    usualFolder,
    playsAv1,
    onChange,
  });
  settings.onChange(() => {
    downloads.queue.settingsChanged();
    onChange();
  });
  return { host, downloads, settings };
}
