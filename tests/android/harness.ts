// Runs the real app on a phone, with every address on the internet answered by the test.
// The app is the one people get. Android lets the engine of one chosen app take orders from outside.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { html, startInternet, type Request, type Site } from '../stand-in/internet.ts';
import { displaySize, tapAt } from './glass.ts';
import { adb, PACKAGE, patience, photo, proof, shell } from './phone.ts';
import { Steering, type Which } from './steering.ts';

export { displaySize, html, shell, PACKAGE };

export interface PagePart {
  /** The value of some code in the page. */
  evaluate<Value>(code: string): Promise<Value>;
  tap(selector: string): Promise<void>;
  paste(): Promise<void>;
  address(): Promise<string>;
  /** Loads an address, past everything YouTube's page and SwayDown would do. */
  open(address: string): Promise<void>;
  /** A finger on the display itself, for what only a real one brings about. */
  touch(selector: string): Promise<void>;
}

export interface Phone {
  /** YouTube. */
  page: PagePart;
  /** The page above it, with a video. */
  video: PagePart;
  /** SwayDown's window for downloads. */
  window: PagePart;
  /** Everything the engine asked the internet for. */
  requests: Request[];
  internet: { stop(): void; start(): Promise<void> };
  /** A photo of the display. */
  photo(): Promise<Buffer>;
  /** Puts one into the log, for somebody to look at, when PHONE_PHOTOS is set. */
  keep(name: string): Promise<void>;
  /** A button of the phone, such as HOME or BACK. */
  key(name: string): Promise<void>;
  /** The words on the display, outside the page. */
  screen(): Promise<string>;
  /** A finger on some words on the display, outside the page. */
  tapText(words: string | RegExp, timeout?: number): Promise<void>;
  /** Turns one of the app's switches, as a person does, and comes back to the page, which is loaded anew. */
  flick(name: string): Promise<void>;
  /** The same for a switch that has nothing to do with the page. */
  turn(name: string): Promise<void>;
  /** Taps the app's icon, or comes back to the app. */
  open(): Promise<void>;
  /** Ends the app and starts it again. */
  restart(): Promise<void>;
  /** Finds the app again after something else has started it. */
  find(): Promise<void>;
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
  /** Why this phone cannot do it, if it cannot. */
  unless?: string | false;
}

/** The phone's generation of Android, as the number that counts for apps: 26 is Android 8, 34 is 14. */
export const API = Number(process.env['PHONE_API'] ?? execFileSync('adb', ['shell', 'getprop ro.build.version.sdk'], { encoding: 'utf8' }));

/**
 * Google's virtual phone with Android 17 restarts whenever its display turns. Its slim version, which
 * is the only one that survives leaving an app, takes no photos and has no bars.
 */
export const NO_TURNING = API >= 37 && 'this virtual phone cannot turn its display';
export const NO_PHOTOS = API >= 37 && 'this virtual phone takes no photos';

const HOME = 'https://m.youtube.com/';
/** Where the stand-in internet listens on this computer. */
const RADIO = 8444;
const folder = mkdtempSync(join(tmpdir(), 'sway-phone-'));
after(() => rmSync(folder, { recursive: true, force: true }));

/** A test on the phone. It starts with a newly installed app and ends with a look for crashes. */
export function phoneTest(name: string, run: (phone: Phone) => Promise<void>, options: PhoneOptions = {}): void {
  test(name, { timeout: (options.minutes ?? 1.5) * 60_000 * patience, skip: options.unless ?? false }, async () => {
    const closing: (() => unknown)[] = [];
    let where = async () => 'no page';
    try {
      const phone = await start(options, closing);
      const tell = '`${location.href}, ${document.readyState}, ${document.hidden ? "hidden" : "visible"}, ${document.body?.innerText.slice(0, 200)} ${typeof touched === "object" ? "touched: " + touched.slice(-12).join(", ") + ", moved " + touches : ""}`';
      where = async () => `${await phone.page.evaluate<string>(tell).catch(String)}\n${await phone.video.evaluate<string>(tell).catch(String)}`;
      await run(phone);
      // The app's own mistakes, which a test might not notice.
      const crashes = await crashLog();
      if (crashes) throw new Error(`The app crashed:\n${crashes}`);
    } catch (error) {
      const log = await adb('logcat', '-d').catch(() => '');
      const lines = log.split('\n').filter((line) => /START u0|[IE] Gecko {3}:|AndroidRuntime: [^V]|MediaSession|MediaKey|MediaButton|InputDispatcher.*(key|Key)|GeckoConsole.*([aA]ddon|XPI|[eE]xtension|swaydown|ublock)/.test(line) || (/Activity(Task)?Manager/.test(line) && line.includes(PACKAGE)));
      const states = [
        shell(`cat /data/data/${PACKAGE}/files/diary.txt`),
        // The list of downloads, with what went wrong with each.
        shell(`cat /data/data/${PACKAGE}/files/downloads/downloads/downloads.json 2>/dev/null | grep -E '"(title|state|message|detail|interrupted)"' | head -60 || true`),
        focus(),
        shell(`dumpsys input_method | grep -oE '(mInputShown|mShowRequested|mServedView|mCurMethodId|mIsInputViewShown)=[^ ]*' | sort -u`),
        shell(`dumpsys media_session | grep -iE -A2 'media button session is|audio playback'`),
        shell(`dumpsys audio | grep -E 'AudioPlaybackConfiguration.*(started|muted)' | tail -4`),
        shell(`dumpsys power | grep -E 'mWakefulness='`),
        shell(`am stack list | grep -B3 ${PACKAGE} | cut -c1-700`),
        shell(`dumpsys activity ${PACKAGE}/io.github.gmwester.swaydown.MainActivity | grep SwayDown:`),
        where(),
      ].map((state) => state.then((text) => text.trim(), (problem: Error) => problem.message.split('\n')[0]));
      // With PHONE_SETTING the engine was asked to say more than usual.
      if (process.env['PHONE_SETTING']) console.log(log.split('\n').filter((line) => /GeckoConsole|I Gecko {3}:|Start proc.*swaydown/.test(line)).slice(-160).map((line) => line.slice(6, 420)).join('\n'));
      const down = log.split('\n').findIndex((line) => /FATAL EXCEPTION IN SYSTEM PROCESS|WATCHDOG KILLING/.test(line));
      if (down >= 0) console.log(['Android itself went down:', ...log.split('\n').slice(down, down + 14)].join('\n'));
      console.log(`The first thing that went wrong: ${(error as Error).message.split('\n')[0]}`);
      console.log(await phoneItself());
      console.log([`--- ${name}`, await crashLog(), ...lines.slice(-24), ...(await Promise.all(states))].join('\n'));
      console.log(`PHOTO ${name.replaceAll(/\W+/g, '-')} ${(await photo()).toString('base64')}`);
      throw error;
    } finally {
      // Whatever goes wrong with one of them, the others have to be put away, or the next test finds them still there.
      for (const close of closing.reverse()) await Promise.resolve().then(close).catch(async (problem: Error) => console.log(`Afterwards: ${problem.message}\n${await phoneItself()}`));
    }
  });
}

/** Not every phone has floating windows. */
export const FLOATS = /picture_in_picture/.test(await shell('pm list features'));

const focus = () => shell('dumpsys window | grep mCurrentFocus');


const sideways = async () => {
  const [, width, height] = /cur=(\d+)x(\d+)/.exec(await shell('dumpsys window displays')) ?? [];
  return Number(width) > Number(height);
};

/** What crashed of SwayDown. Other apps on the phone are none of its business. */
const crashLog = async () =>
  (await adb('logcat', '-b', 'crash', '-d').catch(() => '')).split(/(?=.*(?:FATAL EXCEPTION|\*\*\* \*\*\*))/).filter((one) => one.includes(PACKAGE)).join('').split('\n').filter((line) => /FATAL|Exception|Error|signal|>>>|Abort message|#0\d pc|\bat io\.github|Caused/.test(line)).slice(0, 30).join('\n');

/** How the virtual phone itself is doing: now and then a part of it crashes or gets stuck, and takes the rest with it. */
async function phoneItself(): Promise<string> {
  const log = await adb('logcat', '-b', 'all', '-d').catch(() => '');
  const crashed = log.split('\n').filter((line) => (/ Watchdog *:|Fatal signal|>>> .* <<<|Abort message|EXCEPTION IN SYSTEM|init *: .*Service '(surfaceflinger|zygote|media)|lowmemorykiller: Kill|killinfo/.test(line)) && !/screencap|app_process|RuntimeInit/.test(line));
  const ask = (command: string) => shell(`timeout 8 sh -c '${command}'`).catch((problem: Error) => problem.message.split('\n')[0]!);
  return [
    'The phone itself:',
    ...crashed.slice(-90).map((line) => line.slice(0, 220)),
    // Waiting for something that does not come.
    `stuck: ${(await ask('ps -A -o PID,STAT,WCHAN,NAME')).split('\n').filter((line) => /^\s*\d+ D/.test(line)).join('; ')}`,
    `the person's folder: ${await ask('ls /sdcard/Movies | head -5')}`,
    `room and memory: ${await ask('df -h /data | tail -1; head -3 /proc/meminfo')}`,
    ...((await shell('timeout 8 screencap -p > /dev/null; echo "ended with $?"').catch(() => '')).includes('ended with 0') ? [] : await stuckGraphics()),
  ].join('\n');
}

/** Where the display is waiting, seen from the phone and from the program that plays its graphics card. */
async function stuckGraphics(): Promise<string[]> {
  const threads = async (program: string, wanted: RegExp) => {
    const all = await shell(`timeout 25 debuggerd -b $(pidof ${program}) 2>&1`).catch((problem: Error) => problem.message);
    return all.split(/\n\s*\n/).filter((one) => wanted.test(one.trim().split('\n')[0]!)).map((one) => one.trim().split('\n').slice(0, 13).map((line) => line.slice(0, 150)).join('\n')).slice(0, 40);
  };
  let host = '';
  try {
    const id = execFileSync('pgrep', ['-f', 'qemu-system.*-avd'], { encoding: 'utf8' }).trim().split('\n').at(-1)!;
    const all = execFileSync('sudo', ['-n', 'gdb', '-p', id, '-batch', '-ex', 'thread apply all bt 9'], { encoding: 'utf8', timeout: 90_000, maxBuffer: 64_000_000, stdio: ['ignore', 'pipe', 'ignore'] });
    // Most of them wait for work, all in the same way.
    const alike = new Map<string, { name: string; times: number }>();
    for (const one of all.split(/\n(?=Thread \d+ )/).slice(1)) {
      const [name, ...frames] = one.trim().split('\n');
      const course = frames.filter((line) => line.startsWith('#')).map((line) => line.replace(/0x[0-9a-f]+ in /, '').replace(/\(.*?\) from .*\//, ' ').slice(0, 130)).join('\n');
      alike.set(course, { name: name!.slice(0, 90), times: (alike.get(course)?.times ?? 0) + 1 });
    }
    host = [...alike].map(([course, { name, times }]) => `${times} x ${name}\n${course}`).join('\n').slice(0, 24_000);
  } catch (problem) {
    host = (problem as Error).message.split('\n')[0]!;
  }
  return [
    'The display does not answer.',
    ...(await threads('surfaceflinger', /./)),
    'SwayDown:',
    ...(await threads(PACKAGE, /"(\S*swaydown\S*|main|RenderThread|Compositor|Renderer\S*|hwuiTask\d|SwRenderer|Gecko)"/)),
    'The program that plays the graphics card:',
    host,
    existsSync('emulator.log') ? readFileSync('emulator.log', 'utf8').split('\n').slice(-25).map((line) => line.slice(0, 220)).join('\n') : 'no log of the virtual phone here',
  ];
}

/** Whatever has to be put away afterwards goes on the list, also when the start does not work out. */
async function start(options: PhoneOptions, closing: (() => unknown)[]): Promise<Phone> {
  const requests: Request[] = [];
  const site = noting(options.site ?? (() => html('<h1>YouTube stand-in</h1>')));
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
  // PHONE_LOG=MediaControl:5 lets the engine write what it does into Android's log, and
  // PHONE_SETTING="dom.audio_session.enabled: false" tries one of its settings.
  const [log, setting] = [process.env['PHONE_LOG'], process.env['PHONE_SETTING']];
  // Without that word the engine lets nobody look into SwayDown's own window.
  writeFileSync(
    join(folder, 'config.yaml'),
    `args:\n  - --remote-debugging-port\n  - "9222"\n${settings || (setting ? 'prefs:\n' : '')}${setting ? `  ${setting}\n` : ''}env:\n  MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: "1"\n${log ? `  MOZ_LOG: "${log}"\n` : ''}`,
  );
  const ready = [
    `am force-stop ${PACKAGE}`,
    `pm clear ${PACKAGE}`,
    `am set-debug-app --persistent ${PACKAGE}`,
    'settings put system accelerometer_rotation 0',
    'settings put system user_rotation 0',
    'settings put global always_finish_activities 0',
    'settings put secure show_ime_with_hard_keyboard 1',
    // Android's own hint the first time an app fills the display. It darkens the picture.
    'settings put secure immersive_mode_confirmations confirmed',
    'cmd uimode night no',
    'input keyevent KEYCODE_WAKEUP',
    'wm dismiss-keyguard',
    'logcat -b all -c',
  ].join('; ') + ' || true';
  // Now and then a virtual phone goes down by itself and starts again.
  await until(async () => /: found/.test(await shell('service check activity')), 'Android to be there', 90_000);
  // The oldest phone drops the line now and then. Doing all of this twice does no harm.
  await shell(ready).catch(() => pause(2000).then(() => shell(ready)));
  await adb('push', join(folder, 'config.yaml'), `/data/local/tmp/${PACKAGE}-geckoview-config.yaml`);
  // The engine refuses orders that seem to be for another port, so it is the same one here.
  await adb('forward', 'tcp:9222', 'tcp:9222');
  if (options.offline || options.real) await adb('reverse', '--remove', 'tcp:8443').catch(() => {});
  else await startNet();

  let steering: Steering | undefined;
  closing.push(() => steering?.close());
  const open = async () => {
    // The browser of the oldest test phone crashes, and says so in front of everything else.
    await shell(`${API < 28 ? 'am force-stop org.chromium.webview_shell; ' : ''}am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS`);
    // Android may still be busy ending the app of the test before, and take the new one down with it.
    for (let tries = 1; ; tries += 1) {
      await shell(`am start -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n ${PACKAGE}/io.github.gmwester.swaydown.MainActivity`);
      try {
        return void (await until(async () => (await focus()).includes('MainActivity'), 'the app to be on the display', 5000));
      } catch (problem) {
        if (tries === 3) throw problem;
      }
    }
  };
  // While an app is going, Android may miss that it is to turn the display back. That shows only now,
  // because the home screen stands upright in any case.
  const standUp = async () => {
    for (let tries = 0; !NO_TURNING && (await sideways()); tries += 1) {
      const why = await shell(`dumpsys window displays | grep -iE 'UserRotation|mRotation=|LastOrientation|AppOrientation|DeferredRotation|FixedRotation' | head -20; settings get system accelerometer_rotation; settings get system user_rotation`);
      console.log(`The display is sideways: ${why}`);
      if (tries === 4) throw new Error('The display stays sideways');
      await shell('settings put system user_rotation 1; sleep 0.5; settings put system user_rotation 0; sleep 1.5');
    }
  };
  const connect = async () => {
    steering?.close();
    await open();
    await standUp();
    steering = await until(() => Steering.connect(9222), 'the engine to start', 20_000);
    if (!internet && !options.real) return;
    await until(async () => (await steering!.evaluate(`location.protocol === 'https:' && document.readyState === 'complete'`)), 'the first page');
    await settled();
  };
  /** uBlock Origin may be late for a page, which is then loaded once more. */
  const settled = async () => {
    if (!blocking || options.real || !(await steering!.evaluate('/(^|\\.)youtube\\.com$/.test(location.hostname) && !/^(accounts|consent)\\./.test(location.hostname)'))) return;
    await until(() => steering!.evaluate(`window.early && document.readyState === 'complete'`), "the page with uBlock Origin's fixes");
  };
  let blocking = true;
  await connect();

  const tapText = async (wanted: string | RegExp, timeout = 10_000) => {
    const long = (await focus()).includes('DetailsActivity') ? 3 : 1;
    const place = await until(async () => {
      // Older versions of Android add to a switch's name whether it is on.
      const found = (await words()).map((one) => ({ ...one, text: one.text.replace(/ (ON|OFF)$/, '') })).find(({ text }) => (typeof wanted === 'string' ? text === wanted : wanted.test(text)));
      if (!(await focus()).includes('DetailsActivity')) return found;
      // That page is longer than the display, and at its end lie the phone's own buttons.
      const [width, height] = await displaySize();
      if (found && found.y < height * 0.85) return found;
      await shell(`input swipe ${width / 2} ${Math.round(height * 0.7)} ${width / 2} ${Math.round(height * 0.35)} 400; sleep 0.4`);
      return undefined;
    }, `${wanted} on the display`, timeout * long);
    await tapAt(place);
  };
  const turn = async (name: string) => {
    await shell(`am start -n ${PACKAGE}/io.github.gmwester.swaydown.DetailsActivity`);
    await tapText(name);
    await shell('input keyevent KEYCODE_BACK');
    await until(async () => (await focus()).includes('MainActivity'), 'the page to be on the display again');
  };
  const part = (which: Which): PagePart => ({
    evaluate: (code) => steering!.evaluate(code, which),
    tap: (selector) => steering!.tap(selector, which),
    paste: () => steering!.paste(which),
    async touch(selector) {
      // A finger only counts on what has been drawn.
      await steering!.evaluate('Promise.race([new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 100, 0)))), new Promise((done) => setTimeout(done, 1500, 0))])', which);
      const [x, y] = await steering!.evaluate<[number, number]>(
        `(() => { const box = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return [mozInnerScreenX + box.x + box.width / 2, mozInnerScreenY + box.y + box.height / 2].map((one) => one * devicePixelRatio); })()`,
        which,
      );
      await tapAt({ x, y });
    },
    address: async () => (await steering!.page(which)).url,
    open: async (address) => {
      const { context } = await steering!.page(which);
      const url = new URL(address, HOME).href;
      await steering!.evaluate('window.before = 1', which);
      // SwayDown loads a page once more when uBlock Origin was late for it, which ends the first try.
      await steering!.ask('browsingContext.navigate', { context, url, wait: 'none' }).catch((problem: Error) => {
        if (!problem.message.includes('NS_BINDING_ABORTED')) throw problem;
      });
      await until(() => steering!.evaluate(`!window.before && document.readyState === 'complete' && location.href === ${JSON.stringify(url)}`, which), `the page ${address}`);
      await settled();
    },
  });
  return {
    page: part('page'),
    video: part('video'),
    window: part('window'),
    requests,
    internet: { stop: stopNet, start: startNet },
    photo,
    keep: async (name) => {
      if (!process.env['PHONE_PHOTOS']) return;
      await pause(600);
      console.log(`PHOTO ${name} ${(await photo()).toString('base64')}`);
    },
    key: async (name) => void (await shell(`input keyevent KEYCODE_${name}`)),
    screen: async () => (await words()).map(({ text }) => text).join('\n'),
    tapText,
    turn,
    async flick(name) {
      await steering!.evaluate('window.before = 1');
      await turn(name);
      // The page is loaded anew with the switch as it is now.
      await until(() => steering!.evaluate(`!window.before && document.readyState === 'complete'`), 'the page to be loaded again');
      if (name === 'Block ads and trackers') blocking = !blocking;
      await settled();
    },
    open,
    async restart() {
      await shell(`am force-stop ${PACKAGE}`);
      await connect();
    },
    async find() {
      steering?.close();
      steering = await until(() => Steering.connect(9222), 'the engine to start', 20_000);
    },
  };
}

/** Lets every page note whether uBlock Origin's fixes were there before anything of its own. */
function noting(site: Site): Site {
  return async (request) => {
    const given = await site(request);
    const answer = typeof given === 'string' ? html(given) : given;
    if (typeof answer?.body !== 'string') return answer;
    return { ...answer, body: answer.body.replace('<head>', `<head><script>window.early = Boolean(Object.getOwnPropertyDescriptor(window, 'ytInitialPlayerResponse')?.get)</script>`) };
  };
}

/** What is written on the display, and where. */
async function words(): Promise<{ text: string; x: number; y: number }[]> {
  const file = '/data/local/tmp/display.xml';
  // Only what would be read out. Below the small player lies a whole page with a Play button of its own.
  const xml = await shell(`rm -f ${file}; uiautomator dump --compressed ${file} > /dev/null; cat ${file}`);
  return [...xml.matchAll(/<node [^>]*>/g)].flatMap(([node]) => {
    // A text with quotation marks in it stands between single ones.
    const part = (name: string) => new RegExp(` ${name}=(?:"([^"]+)"|'([^']+)')`).exec(node)?.slice(1).find(Boolean);
    const text = part('text') ?? part('content-desc');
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
