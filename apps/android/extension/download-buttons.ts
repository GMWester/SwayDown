// Beside YouTube's page, while the switch for it is on: SwayDown's Download buttons.

import { phoneButtons } from '../../../packages/page/src/isolated/phone-buttons.ts';
import browser from './browser.ts';
import type { Wanted } from './messages.ts';

phoneButtons((address) => {
  const wanted: Wanted = { kind: 'download', address };
  void browser.runtime.sendMessage(wanted);
});
