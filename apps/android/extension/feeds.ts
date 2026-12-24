// The way to YouTube's custom feeds, for those who have them.

import { tell } from '../../../packages/page/src/across.ts';
import { FEEDS, feedsButton, feedsPage } from '../../../packages/page/src/isolated/phone-feeds.ts';

const open = (address: string) => tell('open', { address, picture: null });
if (location.hostname === new URL(FEEDS).hostname) feedsPage(open);
else feedsButton(() => open(FEEDS));
