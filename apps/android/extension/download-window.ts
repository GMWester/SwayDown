// The window for downloads, seen from the background: what it shows, and what is done when something in it is
// pressed. The downloads go on whether it is open or not.

import type { Port } from './browser.ts';
import type { Look } from '../../../packages/core/src/themes.ts';
import { neighbours } from '../../../packages/downloads/src/shelves.ts';
import { openDownloads, type PhoneDownloads } from './downloads.ts';
import type { PhoneAppearance } from './appearance.ts';
import type { Hidden } from './hidden.ts';
import type { SavedVideo } from './host.ts';
import type { AppSwitch, FromBackground, Switches } from './messages.ts';
import type { FromWindow, PhoneActions, PhoneState, Section, ToWindow } from './window-messages.ts';

/** News comes many times a second while something is on its way, each time with the whole list. */
const AT_MOST_EVERY = 300;
/** For the notification that is far too often. */
const NOTE_AT_MOST_EVERY = 1000;
const A_MOMENT = 3000;
const BUSY = ['waiting', 'preparing', 'downloading', 'saving'];

type FromApp = { switches: AppSwitch[] } & Pick<Switches, 'versions'>;

export interface DownloadWindowOptions {
  /** Tells the app something. */
  tell(message: FromBackground): void;
  appearance: Promise<PhoneAppearance>;
  /** Puts another look on everything. */
  wear(look: Look): Promise<void>;
  hidden: Promise<Hidden>;
}

export class DownloadWindow {
  readonly #options: DownloadWindowOptions;
  /** What the app has said about itself. */
  #app: FromApp = { switches: [], versions: { app: '', engine: '', blocker: null } };
  #appearance: PhoneAppearance | null = null;
  #hidden: Hidden | null = null;
  readonly #lines = new Set<Port<ToWindow, FromWindow>>();
  #phone: Promise<PhoneDownloads> | null = null;
  #ready: PhoneDownloads | null = null;
  #section: Section = 'download';
  #folder = '';
  #telling: ReturnType<typeof setTimeout> | undefined;
  #noting: ReturnType<typeof setTimeout> | undefined;
  /** Whether the app knows of downloads that are on their way. */
  #busy = false;
  /** What the app was told of saved videos last. */
  #saved = '';
  /** Since when a row of downloads is going on. */
  #since = Date.now();

  constructor(options: DownloadWindowOptions) {
    this.#options = options;
  }

  #show(open: boolean): void {
    this.#options.tell({ kind: 'window', open });
  }

  /** The app says something about itself. */
  know(news: Partial<FromApp>): void {
    this.#app = { ...this.#app, ...news };
    this.#tell();
  }

  /** Reads the list from before. Anything that comes earlier waits for it. */
  open(): Promise<PhoneDownloads> {
    this.#phone ??= openDownloads(() => {
      this.#tell();
      this.#note();
    }).then(async (phone) => {
      this.#appearance = await this.#options.appearance;
      this.#hidden = await this.#options.hidden;
      this.#ready = phone;
      this.#folder = await phone.host.nameOf(phone.downloads.folder);
      await phone.downloads.queue.checkFiles();
      this.#tell();
      this.#tellSaved();
      return phone;
    });
    return this.#phone;
  }

  /** Goes on with what was cut off, once YouTube itself has had its turn, and says how things are. */
  goOnSoon(): void {
    const goOn = async () => {
      const { downloads } = await this.open();
      downloads.queue.resume();
      this.#say();
    };
    setTimeout(goOn, this.#ready ? 0 : A_MOMENT);
  }

  async showDownloads(): Promise<void> {
    this.#section = 'downloads';
    this.#show(true);
    const { downloads } = await this.open();
    await downloads.queue.checkFiles();
    this.#tell();
  }

  /** Opens the window with what an address can be saved as. */
  async look(address: string): Promise<void> {
    this.#section = 'download';
    this.#show(true);
    this.#tell();
    const { downloads } = await this.open();
    await downloads.look(address);
  }

  connect(line: Port<ToWindow, FromWindow>): void {
    this.#lines.add(line);
    line.onDisconnect.addListener(() => void this.#lines.delete(line));
    line.onMessage.addListener(({ id, do: name, values }) => {
      this.#act(name, values).then(
        (value) => line.postMessage({ id, value }),
        (error: unknown) => line.postMessage({ id, error: String(error) }),
      );
    });
    void this.open().then(({ downloads }) => downloads.queue.checkFiles());
    this.#tell();
  }

  async #act(name: string, values: unknown[]): Promise<unknown> {
    const actions = this.#actions(await this.open());
    if (!Object.hasOwn(actions, name)) throw new Error(`The window has no action called ${name}`);
    return (actions as unknown as Record<string, (...values: unknown[]) => unknown>)[name]!(...values);
  }

  #actions({ host, downloads, settings }: PhoneDownloads): PhoneActions {
    const { queue } = downloads;
    const show = (section: Section) => {
      this.#section = section;
      this.#tell();
    };
    return {
      show(section) {
        if (section === 'downloads') void queue.checkFiles();
        show(section);
      },
      close: () => this.#show(false),
      look: (address = '') => void downloads.look(address),
      lookAgain: () => void downloads.lookAgain(),
      lookWithAccount: () => void downloads.lookWithAccount(),
      async download(choice) {
        await host.mayWrite(downloads.folder);
        downloads.download(choice);
        show('downloads');
      },
      async downloadPlaylist(places, wishes) {
        await host.mayWrite(downloads.folder);
        downloads.downloadPlaylist(places, wishes);
        show('downloads');
      },
      stopDownload: (id) => queue.cancel(id),
      stopAllDownloads: () => queue.cancelAll(),
      async goOnDownloading() {
        await host.mayWrite(downloads.folder);
        queue.goOn();
      },
      async retryDownload(id, useAccount) {
        await host.mayWrite(downloads.folder);
        queue.retry(id, useAccount ? { useAccount } : {});
      },
      forgetDownload: (id) => queue.remove(id),
      watchDownload: async (id) => {
        await queue.checkFiles();
        this.#tellSaved();
        if (!downloads.find(id)?.missing) await host.watch(id);
      },
      async showDownload(id) {
        const file = downloads.find(id)?.file;
        if (file) await host.openElsewhere(file);
      },
      async picture(id) {
        const path = downloads.find(id)?.picture;
        return path ? host.picture(path) : null;
      },
      changeSettings: async ({ look, ...change }) => {
        settings.update(change);
        if (!look) return;
        const { look: before } = this.#appearance!;
        await this.#options.wear({ ...before, ...look, colors: { ...before.colors, ...look.colors } });
        this.#tell();
      },
      setSwitch: (key, on) => this.#options.tell({ kind: 'switch', key, on }),
      openDetails: () => this.#options.tell({ kind: 'details' }),
      openBlocker: () => this.#options.tell({ kind: 'blocker' }),
      pickToHide: () => this.#options.tell({ kind: 'pick' }),
      showAgain: async (rule) => {
        await this.#hidden!.show(rule);
        this.#tell();
      },
      chooseDownloadFolder: async () => {
        const folder = await host.pickFolder();
        if (folder === null) return;
        downloads.chooseFolder(folder);
        this.#folder = await host.nameOf(folder);
        this.#tell();
      },
      updateDownloader: async () => {
        const result = await downloads.updates.check(true);
        this.#tell();
        return result;
      },
    };
  }

  #state({ downloads, settings }: PhoneDownloads): PhoneState {
    const { queue, subject, updates } = downloads;
    const { own, look } = this.#appearance!;
    return {
      platform: 'android',
      dark: own?.dark ?? true,
      colors: own?.colors ?? null,
      onScreen: null,
      subject,
      downloads: queue.list(),
      paused: queue.paused,
      heldUp: queue.heldUp,
      settings: { ...settings.get(), look },
      places: { downloads: this.#folder },
      section: this.#section,
      switches: this.#app.switches,
      hidden: this.#hidden!.rules,
      versions: { ...this.#app.versions, downloader: updates.version },
    };
  }

  /** Gives the app the list of what can be watched, whenever that is another one. */
  #tellSaved(): void {
    if (!this.#ready) return;
    const all = this.#ready.downloads.queue.list();
    const saved = all.flatMap((item): SavedVideo[] => {
      if (item.state !== 'done' || !item.file || item.missing) return [];
      const { before, after } = neighbours(item, all);
      const { id, title, channel, seconds, label, picture, position, chapters, playlist, file } = item;
      return [{ id, title, channel, seconds, label, picture, position, chapters, playlist, file, next: after?.id ?? null, previous: before?.id ?? null }];
    });
    const text = JSON.stringify(saved);
    if (text === this.#saved) return;
    this.#saved = text;
    void this.#ready.host.saved(saved);
  }

  /** Tells the app, at once when something begins or ends, and otherwise now and then. */
  #note(): void {
    if (!this.#ready) return;
    const { active } = this.#ready.downloads.queue;
    if (Boolean(active) !== this.#busy) {
      if (active) this.#since = Date.now();
      return this.#say();
    }
    if (!active) return;
    this.#noting ??= setTimeout(() => this.#say(), NOTE_AT_MOST_EVERY);
  }

  #say(): void {
    if (!this.#ready) return;
    clearTimeout(this.#noting);
    this.#noting = undefined;
    const { downloads, host } = this.#ready;
    const list = downloads.queue.list();
    const now = list.filter(({ state }) => BUSY.includes(state));
    const saved = list.filter(({ state, savedAt }) => state === 'done' && (savedAt ?? 0) >= this.#since);
    const running = now.filter(({ total }) => total);
    this.#busy = now.length > 0;
    void host.busy({
      active: now.length,
      title: (now.find(({ state }) => state !== 'waiting') ?? saved[0])?.title ?? '',
      done: running.reduce((sum, { done }) => sum + done, 0),
      total: running.reduce((sum, { total }) => sum + (total ?? 0), 0),
      saved: saved.length,
    });
  }

  #tell(): void {
    if (!this.#ready || this.#telling !== undefined) return;
    this.#telling = setTimeout(() => {
      this.#telling = undefined;
      if (!this.#ready) return;
      this.#tellSaved();
      if (!this.#lines.size) return;
      const state = this.#state(this.#ready);
      for (const line of this.#lines) line.postMessage({ state });
    }, AT_MOST_EVERY);
  }
}
