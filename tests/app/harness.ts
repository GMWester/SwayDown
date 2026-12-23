// Runs the real app with every address on the internet answered by the test.
// The app itself is untouched: the engine is told to look up every host on this machine.

import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:https';
import type { IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Duplex } from 'node:stream';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, test } from 'node:test';
import { _electron, type ElectronApplication, type Page } from 'playwright-core';
import { downloaderName } from '../../apps/desktop/src/main/downloads/processes.ts';

export const root = resolve(import.meta.dirname, '../..');
const electronPath: string = createRequire(import.meta.url)('electron');

export interface Request {
  url: URL;
  method: string;
  headers: IncomingHttpHeaders;
}

export interface Answer {
  status?: number;
  headers?: Record<string, string>;
  body?: string | Buffer;
}

/** Answers one request, or returns nothing for an empty page. */
export type Site = (request: Request) => Answer | string | void;

export interface Running {
  app: ElectronApplication;
  /** SwayDown's own bar. */
  bar: Page;
  /** The YouTube view. */
  youtube: Page;
  /** Everything the engine asked the internet for. */
  requests: Request[];
  /** Addresses handed to the person's own browser. */
  opened(): Promise<string[]>;
  data: string;
  home: string;
  /** Where finished videos go in tests. */
  videos: string;
  /** SwayDown's panel, opened at one of its sections. */
  panel(section: 'This video' | 'This playlist' | 'Downloads' | 'Blocking' | 'Settings'): Promise<Page>;
  /** What the downloader was told to do. */
  asked(): { args: string[]; account: string | null }[];
  close(): Promise<void>;
}

export interface LaunchOptions {
  site?: Site;
  data?: string;
  /** Settings to start with. */
  settings?: Record<string, unknown>;
  env?: Record<string, string>;
  flags?: string[];
}

/** A test that starts the app. A stuck one fails after a few seconds instead of holding up the rest. */
export function appTest(name: string, run: () => Promise<void>, options: { skip?: boolean } = {}): void {
  test(name, { timeout: 12_000, ...options }, run);
}

const temporary: string[] = [];
const running = new Set<ElectronApplication>();
after(() => {
  // A test that got stuck never closed its app, which would keep the whole run waiting.
  for (const app of running) app.process().kill('SIGKILL');
  for (const folder of temporary) rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
});

export function temporaryFolder(name: string): string {
  const folder = mkdtempSync(join(tmpdir(), `sway-${name}-`));
  temporary.push(folder);
  return folder;
}

export function html(body: string, head = ''): Answer {
  return {
    headers: { 'content-type': 'text/html; charset=utf-8' },
    body: `<!doctype html><html><head><title>Stand-in</title>${head}</head><body>${body}</body></html>`,
  };
}

export async function launchApp(options: LaunchOptions = {}): Promise<Running> {
  const requests: Request[] = [];
  const internet = await startInternet(options.site ?? (() => html('<h1>YouTube stand-in</h1>')), requests);
  const data = options.data ?? temporaryFolder('data');
  const home = temporaryFolder('home');
  const videos = temporaryFolder('videos');
  if (options.settings) {
    const downloads = { folder: videos, ...(options.settings['downloads'] as object | undefined) };
    writeFileSync(join(data, 'settings.json'), JSON.stringify({ ...options.settings, downloads }));
  }
  const log = join(data, 'asked.log');
  putFakeDownloader(data);

  const app = await _electron.launch({
    executablePath: electronPath,
    args: [
      ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []),
      `--host-resolver-rules=MAP * 127.0.0.1:${internet.port}`,
      '--ignore-certificate-errors',
      '--no-proxy-server',
      ...(options.flags ?? []),
      root,
    ],
    env: { ...cleanEnvironment(), HOME: home, SWAYDOWN_DATA: data, FAKE_LOG: log, ...options.env },
  });
  running.add(app);
  // Whatever the app itself did not expect, the tests must not overlook.
  let unexpected = '';
  app.process().stderr?.on('data', (data: Buffer) => {
    if (String(data).includes('SwayDown did not expect this')) unexpected += String(data);
  });
  await app.evaluate(({ shell }) => {
    const opened: string[] = [];
    Object.assign(globalThis, { opened });
    shell.openExternal = async (url: string) => void opened.push(url);
  });

  const bar = await pageAt(app, (url) => url.startsWith('sway://ui/bar.html'));
  // Without a connection it shows the engine's own error page, which nobody gets to see.
  const youtube = await pageAt(app, (url) => /^(https|chrome-error):/.test(url));
  let closed = false;
  return {
    app,
    bar,
    youtube,
    requests,
    data,
    home,
    videos,
    async panel(section) {
      const button = { 'This video': 'Download this video', 'This playlist': 'Download this playlist', Downloads: /^Downloads$|downloads? running$/, Blocking: /blocked$/, Settings: 'Settings' }[section];
      await bar.getByRole('button', { name: button }).click();
      const panel = await pageAt(app, (url) => url.startsWith('sway://ui/panel.html'));
      await panel.getByRole('tab', { name: section, exact: true, selected: true }).waitFor();
      return panel;
    },
    asked: () => {
      try {
        return readFileSync(log, 'utf8').trim().split('\n').map((line) => JSON.parse(line) as { args: string[]; account: string | null });
      } catch {
        return [];
      }
    },
    opened: () => app.evaluate(() => (globalThis as unknown as { opened: string[] }).opened),
    async close() {
      if (closed) return;
      closed = true;
      const started = Date.now();
      await app.close().catch(() => {});
      running.delete(app);
      const took = Date.now() - started;
      internet.stop();
      if (unexpected) throw new Error(unexpected);
      // It has a few seconds to put downloads on the disk, but nothing here takes that long.
      if (took > 4000) throw new Error(`Quitting took ${took} ms`);
    },
  };
}

/** SwayDown uses the newest downloader it finds in its data folder, so that is where the stand-in goes. */
function putFakeDownloader(data: string): void {
  const folder = join(data, 'downloader', '9999.1.1');
  mkdirSync(folder, { recursive: true });
  const program = join(folder, downloaderName(process.platform, process.arch));
  writeFileSync(program, `#!/usr/bin/env node\nimport(${JSON.stringify(join(root, 'tests/app/fake-downloader.mjs'))});\n`, { mode: 0o755 });
}

/** Waits for one of the app's pages by its address. */
export async function pageAt(app: ElectronApplication, matches: (url: string) => boolean): Promise<Page> {
  return until(() => app.windows().find((page) => matches(page.url())), 'the page to open');
}

/**
 * Real mouse clicks, for links the app is expected to refuse. The places are looked up first:
 * after a refused page change the test tool waits for it forever before looking at the page again.
 */
export async function press(page: Page, selectors: string[], afterEach?: (index: number) => Promise<unknown>): Promise<void> {
  const places = [];
  for (const selector of selectors) {
    const box = await page.locator(selector).boundingBox();
    if (!box) throw new Error(`${selector} is not on screen`);
    places.push([box.x + box.width / 2, box.y + box.height / 2] as const);
  }
  for (const [index, [x, y]] of places.entries()) {
    await page.mouse.click(x, y);
    await afterEach?.(index);
  }
}

/** Polls until the check gives something truthy, and returns it. */
export async function until<T>(
  check: () => T | Promise<T>,
  what: string,
  timeout = 8000,
): Promise<Exclude<T, false | null | undefined | void>> {
  const end = Date.now() + timeout;
  let last: unknown;
  while (Date.now() < end) {
    try {
      const value = await check();
      if (value) return value as Exclude<T, false | null | undefined | void>;
      last = value;
    } catch (error) {
      last = error;
    }
    await new Promise((done) => setTimeout(done, 40));
  }
  throw new Error(`Gave up waiting for ${what}. Last seen: ${last instanceof Error ? last.message : JSON.stringify(last)}`);
}

function cleanEnvironment(): Record<string, string> {
  const environment = { ...process.env } as Record<string, string>;
  for (const name of ['ELECTRON_RUN_AS_NODE', 'XDG_CONFIG_HOME', 'XDG_CACHE_HOME', 'XDG_DATA_HOME', 'NODE_OPTIONS']) {
    delete environment[name];
  }
  return environment;
}

async function startInternet(site: Site, requests: Request[]): Promise<{ port: number; stop(): void }> {
  const sockets = new Set<Duplex>();
  const server: Server = createServer(certificate(), (incoming, outgoing) => {
    const url = new URL(incoming.url ?? '/', `https://${incoming.headers.host ?? 'unknown'}`);
    const request: Request = { url, method: incoming.method ?? 'GET', headers: incoming.headers };
    requests.push(request);
    const reply = site(request) ?? { status: 204 };
    const answer = typeof reply === 'string' ? html(reply) : reply;
    outgoing.writeHead(answer.status ?? 200, { 'cache-control': 'no-store', ...answer.headers });
    outgoing.end(answer.body);
  });
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return {
    port: (server.address() as AddressInfo).port,
    stop() {
      server.close();
      for (const socket of sockets) socket.destroy();
    },
  };
}

let made: { key: Buffer; cert: Buffer } | undefined;

/** A throwaway certificate for this run; the engine is told not to check it. */
function certificate(): { key: Buffer; cert: Buffer } {
  if (made) return made;
  const folder = temporaryFolder('certificate');
  const key = join(folder, 'key.pem');
  const cert = join(folder, 'cert.pem');
  execFileSync(
    'openssl',
    ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-days', '2', '-subj', '/CN=stand-in', '-keyout', key, '-out', cert],
    { stdio: 'ignore' },
  );
  made = { key: readFileSync(key), cert: readFileSync(cert) };
  return made;
}
