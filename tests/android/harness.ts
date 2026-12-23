// Runs the real app on a phone, with every address on the internet answered by the test.
// The app is the one people get. Android lets the engine of one chosen app take orders from outside.

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { html, startInternet, type Request, type Site } from '../stand-in/internet.ts';
import { adb, PACKAGE, patience, photo, proof, shell } from './phone.ts';
import { Steering } from './steering.ts';

export { html, shell, PACKAGE };

export interface Phone {
  page: Pick<Steering, 'evaluate' | 'tap' | 'paste'> & { address(): Promise<string>; open(address: string): Promise<void> };
  /** Everything the engine asked the internet for. */
  requests: Request[];
  internet: { stop(): void; start(): Promise<void> };
  /** A photo of the display. */
  photo(): Promise<Buffer>;
  /** A button of the phone, such as HOME or BACK. */
  key(name: string): Promise<void>;
  /** The words on the display, outside the page. */
  screen(): Promise<string>;
  /** A finger on some words on the display, outside the page. */
  tapText(words: string): Promise<void>;
  /** Turns one of the app's switches, as a person does, and comes back to the page. */
  flick(name: string): Promise<void>;
  /** Taps the app's icon, or comes back to the app. */
  open(): Promise<void>;
  /** Ends the app and starts it again. */
  restart(): Promise<void>;
}

export interface PhoneOptions {
  site?: Site;
  /** Start without an internet. */
  offline?: boolean;
  /** The real internet, for looking at the real YouTube. */
  real?: boolean;
  /** Bring the internet in through the virtual phone's radio, which Android can shut off, not through the cable. */
  radio?: boolean;
  /** For tests that need longer than most. */
  minutes?: number;
}

const HOME = 'https://m.youtube.com/';
/** Where the stand-in internet listens on this computer. */
const RADIO = 8444;
const folder = mkdtempSync(join(tmpdir(), 'sway-phone-'));
after(() => rmSync(folder, { recursive: true, force: true }));

/** A test on the phone. It starts with a newly installed app and ends with a look for crashes. */
export function phoneTest(name: string, run: (phone: Phone) => Promise<void>, options: PhoneOptions = {}): void {
  test(name, { timeout: (options.minutes ?? 1.5) * 60_000 * patience }, async () => {
    const closing: (() => unknown)[] = [];
    let where = async () => 'no page';
    try {
      const phone = await start(options, closing);
      where = async () => phone.page.evaluate<string>('`${location.href}, ${document.readyState}, ${document.body?.innerText.slice(0, 200)}`').catch(String);
      await run(phone);
      // The app's own mistakes, which a test might not notice.
      const crashes = await crashLog();
      if (crashes) throw new Error(`The app crashed:\n${crashes}`);
    } catch (error) {
      const log = await adb('logcat', '-d').catch(() => '');
      const diary = await shell(`cat /data/data/${PACKAGE}/files/diary.txt`).catch(() => 'no diary');
      const windows = await shell('dumpsys window | grep mCurrentFocus').catch(() => '');
      console.log(`--- ${name}\n${await crashLog()}\n${log.split('\n').filter((line) => /START u0|I Gecko {3}:|E Gecko {3}:|AndroidRuntime: [^V]/.test(line)).slice(-15).join('\n')}\n${diary}\n${windows.trim()}\n${await where()}`);
      throw error;
    } finally {
      for (const close of closing.reverse()) await close();
    }
  });
}

const crashLog = async () =>
  (await adb('logcat', '-b', 'crash', '-d').catch(() => '')).split('\n').filter((line) => /FATAL|Exception|Error|signal|>>>|Abort message|#0\d pc|\bat io\.github|Caused/.test(line)).slice(0, 30).join('\n');

/** Whatever has to be put away afterwards goes on the list, also when the start does not work out. */
async function start(options: PhoneOptions, closing: (() => unknown)[]): Promise<Phone> {
  const requests: Request[] = [];
  const site = options.site ?? (() => html('<h1>YouTube stand-in</h1>'));
  let internet: { port: number; stop(): void } | undefined;
  const startNet = async () => {
    internet = await startInternet(site, requests, proof(), RADIO);
    await adb('reverse', 'tcp:8443', `tcp:${internet.port}`);
  };
  const stopNet = () => {
    internet?.stop();
    internet = undefined;
  };
  closing.push(stopNet, () => shell(`am force-stop ${PACKAGE}`));

  // A virtual phone finds the computer it runs on at this address.
  const [address, gate] = options.radio ? ['10.0.2.2', RADIO] : ['127.0.0.1', 8443];
  const settings = options.real ? '' : `prefs:\n  network.dns.forceResolve: ${address}\n  network.socket.forcePort: "443=${gate}"\n  security.enterprise_roots.enabled: true\n`;
  writeFileSync(join(folder, 'config.yaml'), `args:\n  - --remote-debugging-port\n  - "9222"\n${settings}`);
  await shell(`am force-stop ${PACKAGE}; pm clear ${PACKAGE}; am set-debug-app --persistent ${PACKAGE}; settings put system accelerometer_rotation 0; settings put system user_rotation 0; settings put global always_finish_activities 0; settings put secure show_ime_with_hard_keyboard 1; cmd uimode night no; input keyevent KEYCODE_WAKEUP; wm dismiss-keyguard; logcat -b all -c || true`);
  await adb('push', join(folder, 'config.yaml'), `/data/local/tmp/${PACKAGE}-geckoview-config.yaml`);
  // The engine refuses orders that seem to be for another port, so it is the same one here.
  await adb('forward', 'tcp:9222', 'tcp:9222');
  if (options.offline || options.real) await adb('reverse', '--remove', 'tcp:8443').catch(() => {});
  else await startNet();

  let steering: Steering | undefined;
  closing.push(() => steering?.close());
  const open = async () => void (await shell(`am start -W -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n ${PACKAGE}/io.github.gmwester.swaydown.MainActivity`));
  const connect = async () => {
    steering?.close();
    await open();
    steering = await until(() => Steering.connect(9222), 'the engine to start', 20_000);
    if (internet || options.real) await until(async () => (await steering!.evaluate(`location.protocol === 'https:' && document.readyState === 'complete'`)), 'the first page');
  };
  await connect();

  const tapText = async (wanted: string) => {
    const place = await until(async () => (await words()).find(({ text }) => text === wanted), `"${wanted}" on the display`);
    await shell(`input tap ${place.x} ${place.y}`);
  };
  return {
    page: {
      evaluate: (code) => steering!.evaluate(code),
      tap: (selector) => steering!.tap(selector),
      paste: () => steering!.paste(),
      address: async () => (await steering!.page()).url,
      open: async (address) => {
        const { context } = await steering!.page();
        await steering!.ask('browsingContext.navigate', { context, url: new URL(address, HOME).href, wait: 'complete' });
      },
    },
    requests,
    internet: { stop: stopNet, start: startNet },
    photo,
    key: async (name) => void (await shell(`input keyevent KEYCODE_${name}`)),
    screen: async () => (await words()).map(({ text }) => text).join('\n'),
    tapText,
    async flick(name) {
      await steering!.evaluate('window.before = 1');
      await shell(`am start -W -n ${PACKAGE}/io.github.gmwester.swaydown.DetailsActivity`);
      await tapText(name);
      await shell('input keyevent KEYCODE_BACK');
      // The page is loaded anew with the switch as it is now.
      await until(() => steering!.evaluate(`!window.before && document.readyState === 'complete'`), 'the page to be loaded again');
    },
    open,
    async restart() {
      await shell(`am force-stop ${PACKAGE}`);
      await connect();
    },
  };
}

/** What is written on the display, and where. */
async function words(): Promise<{ text: string; x: number; y: number }[]> {
  const file = '/data/local/tmp/display.xml';
  const xml = await shell(`rm -f ${file}; uiautomator dump ${file} > /dev/null; cat ${file}`);
  return [...xml.matchAll(/<node [^>]*>/g)].flatMap(([node]) => {
    const text = /(?<= text=")[^"]+/.exec(node)?.[0] ?? /(?<= content-desc=")[^"]+/.exec(node)?.[0];
    const [left, top, right, bottom] = (/(?<= bounds=")[^"]+/.exec(node)?.[0].match(/\d+/g) ?? []).map(Number);
    if (!text) return [];
    const plain = text.replaceAll('&#10;', '\n').replaceAll('&quot;', '"').replaceAll('&apos;', "'").replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&');
    return [{ text: plain, x: (left! + right!) / 2, y: (top! + bottom!) / 2 }];
  });
}

/** Asks again until the answer is something, and returns it. */
export async function until<T>(check: () => T | Promise<T>, what: string, timeout = 10_000): Promise<Exclude<T, false | null | undefined | void>> {
  const end = Date.now() + timeout * patience;
  let last: unknown;
  while (Date.now() < end) {
    try {
      const value = await check();
      if (value) return value as Exclude<T, false | null | undefined | void>;
      last = value;
    } catch (error) {
      last = error;
    }
    await new Promise((done) => setTimeout(done, 200));
  }
  throw new Error(`Gave up waiting for ${what}. Last seen: ${last instanceof Error ? last.message : JSON.stringify(last)}`);
}

export const pause = (milliseconds: number): Promise<void> => new Promise((done) => setTimeout(done, milliseconds));
