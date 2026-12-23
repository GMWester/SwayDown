// Serves SwayDown's own pages and answers them, and nobody else.

import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { ipcMain, protocol, webContents, type IpcMainInvokeEvent } from 'electron';
import { UI_ORIGIN, type AppActions, type AppState } from '../shared/contract.ts';
import { STAND_IN_SCHEME } from './blocking/attach.ts';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.map': 'application/json',
};

const POLICY = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: https://i.ytimg.com",
  "media-src 'self'",
  "font-src 'self'",
].join('; ');

/** All of SwayDown's own schemes. The engine wants to hear about them once, before the app is ready. */
export function registerSchemes(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: 'sway', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
    { scheme: STAND_IN_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
  ]);
}

export interface UiParts {
  /** Folder with the built pages. */
  folder: string;
  state(): AppState;
  actions: AppActions;
  /** Hands out what belongs to saved videos. */
  media(what: string, request: Request): Promise<Response>;
}

/**
 * These addresses exist only for SwayDown's own pages. YouTube runs in a session of its own, which
 * has never heard of them.
 */
export function serveUi({ folder, state, actions, media }: UiParts): { push(): void } {
  protocol.handle('sway', async (request) => {
    const path = decodeURIComponent(new URL(request.url).pathname);
    if (path.startsWith('/media/')) return media(path.slice('/media/'.length), request);
    const file = normalize(join(folder, path));
    const type = TYPES[extname(file)];
    if (!type || !file.startsWith(folder + sep)) return new Response('Not found', { status: 404 });
    try {
      return new Response(new Uint8Array(await readFile(file)), {
        headers: { 'content-type': type, 'content-security-policy': POLICY, 'cache-control': 'no-store' },
      });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });

  ipcMain.handle('sway:state', (event) => {
    onlyOwnPages(event);
    return state();
  });
  ipcMain.handle('sway:do', (event, name: string, ...values: unknown[]) => {
    onlyOwnPages(event);
    if (!Object.hasOwn(actions, name)) throw new Error(`SwayDown has no action called ${String(name)}`);
    return (actions as unknown as Record<string, (...values: unknown[]) => unknown>)[name]!(...values);
  });

  return {
    push() {
      const now = state();
      for (const contents of webContents.getAllWebContents()) {
        if (contents.getURL().startsWith(UI_ORIGIN)) contents.send('sway:state', now);
      }
    },
  };
}

function onlyOwnPages(event: IpcMainInvokeEvent): void {
  if (!event.senderFrame?.url.startsWith(UI_ORIGIN)) throw new Error('Not allowed');
}
