// What of the engine's own interface for extensions SwayDown uses in its background.

import type { Cookie } from '../../../packages/core/src/cookies.ts';

export interface Event<Message> {
  addListener(listener: (message: Message) => void): void;
}

/** A line to the app, or to another page of the extension. */
export interface Port<Out, In> {
  name: string;
  postMessage(message: Out): void;
  onMessage: Event<In>;
  onDisconnect: Event<unknown>;
}

export interface Script {
  id: string;
  js?: string[];
  css?: string[];
  matches: string[];
  excludeMatches: string[];
  runAt: 'document_start';
  world: 'MAIN' | 'ISOLATED';
  persistAcrossSessions: false;
}

/** A script that runs in every page from its beginning, until it is taken back. */
export interface Registered {
  unregister(): Promise<void>;
}

interface Browser {
  runtime: {
    connectNative<Out, In>(name: string): Port<Out, In>;
    /** To the background, from another page of the extension or from a script beside a page. */
    connect<Out, In>(about: { name: string }): Port<Out, In>;
    onConnect: Event<Port<never, never>>;
    sendMessage(message: object): Promise<unknown>;
    onMessage: Event<object>;
  };
  scripting: { unregisterContentScripts(): Promise<void>; registerContentScripts(scripts: Script[]): Promise<void> };
  contentScripts: {
    register(about: { js: { code: string }[]; matches: string[]; excludeMatches: string[]; runAt: 'document_start'; allFrames: boolean }): Promise<Registered>;
  };
  tabs: {
    query(about: { url: string[] }): Promise<{ id: number; url?: string }[]>;
    executeScript(id: number, script: { code: string; allFrames: boolean; runAt: 'document_start' }): Promise<unknown>;
  };
  storage: { local: { get(name: string): Promise<Record<string, unknown>>; set(values: object): Promise<void> } };
  cookies: { getAll(about: { url: string }): Promise<Cookie[]> };
}

export default (globalThis as unknown as { browser: Browser }).browser;
