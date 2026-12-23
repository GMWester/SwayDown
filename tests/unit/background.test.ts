import assert from 'node:assert/strict';
import { test } from 'node:test';
import { onCloseAction, type CloseState } from '../../apps/desktop/src/main/close-action.ts';

const idle: CloseState = { playing: false, downloading: false, keepPlayingWhenClosed: true, platform: 'win32' };
const cases: [what: string, state: Partial<CloseState>, action: ReturnType<typeof onCloseAction>][] = [
  ['nothing going on', {}, 'quit'],
  ['something playing', { playing: true }, 'hide'],
  ['something playing, but the person does not want that', { playing: true, keepPlayingWhenClosed: false }, 'quit'],
  ['a download running', { downloading: true }, 'ask'],
  ['a download running while something plays', { downloading: true, playing: true }, 'hide'],
  ['a download running, and playing on is not wanted', { downloading: true, playing: true, keepPlayingWhenClosed: false }, 'ask'],
  ['nothing going on, on Linux', { platform: 'linux' }, 'quit'],
  // Mac apps stay open without a window, with their icon in the Dock.
  ['nothing going on, on a Mac', { platform: 'darwin' }, 'hide'],
  ['a download running, on a Mac', { platform: 'darwin', downloading: true }, 'hide'],
];
for (const [what, state, action] of cases) test(`closing with ${what}: ${action}`, () => assert.equal(onCloseAction({ ...idle, ...state }), action));
