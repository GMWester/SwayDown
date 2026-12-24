// Beside YouTube's page, while the switch for it is on: SwayDown's Download buttons.

import { phoneButtons } from '../../../packages/page/src/isolated/phone-buttons.ts';
import browser from './browser.ts';
import type { Wanted } from './messages.ts';

const ask = (wanted: Wanted) => void browser.runtime.sendMessage(wanted);
phoneButtons((address) => ask({ kind: 'download', address }), () => ask({ kind: 'downloads' }));
