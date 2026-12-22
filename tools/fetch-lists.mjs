// Puts a copy of every filter list into build/lists/, together with the finished engine for
// the default choices, so that a new SwayDown blocks from its first second.
//
//   node tools/fetch-lists.mjs

import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Blocker, engineFile, listsInUse } from '../apps/desktop/src/main/blocking/blocker.ts';
import { buildEngine } from '../apps/desktop/src/main/blocking/build-engine.ts';
import { FILTER_LISTS, ListStore } from '../apps/desktop/src/main/blocking/lists.ts';
import { defaultSettings } from '../packages/core/src/settings.ts';

const folder = join('build', 'lists');
rmSync(folder, { recursive: true, force: true });
mkdirSync(folder, { recursive: true });
const empty = join('build', 'no-lists');

const store = new ListStore({ folder, bundled: empty, fetch });
const { failed } = await store.refresh(FILTER_LISTS.map(({ id }) => id), true);
if (failed.length) throw new Error(`Could not fetch: ${failed.join(', ')}`);

const fixes = readFileSync(join('apps', 'desktop', 'assets', 'blocking', 'page-fixes.json'), 'utf8');
const blocking = defaultSettings().blocking;
// Read back the way the app will: as the copies that came with it.
const bundled = new ListStore({ folder: join('build', 'lists-check'), bundled: folder, fetch });
const texts = await Promise.all(listsInUse(blocking).map((id) => bundled.load(id)));
writeFileSync(join(folder, engineFile(bundled, fixes, blocking)), buildEngine({ texts: [...texts, ''], fixes }));

const blocker = new Blocker({ lists: bundled, folder: join('build', 'lists-check'), prebuilt: folder, fixes, build: async () => { throw new Error('the finished engine was not used'); } });
await blocker.start(blocking);
const page = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ';
const ask = (url) => blocker.decide({ url, type: 'xhr', page }).action;
const problems = [
  ...['https://googleads.g.doubleclick.net/pagead/id', 'https://www.youtube.com/pagead/interaction/'].filter((url) => ask(url) === 'allow').map((url) => `lets through ${url}`),
  ...['https://www.youtube.com/youtubei/v1/player', 'https://rr1---sn-x.googlevideo.com/videoplayback', 'https://www.youtube.com/api/stats/watchtime'].filter((url) => ask(url) !== 'allow').map((url) => `stops ${url}`),
  ...blocker.missingFixes(page).map((name) => `needs a newer page-fixes.json for "${name}"`),
];
rmSync(join('build', 'lists-check'), { recursive: true, force: true });
if (problems.length) throw new Error(`Today's lists do not work with this version:\n  ${problems.join('\n  ')}`);
console.log(`${FILTER_LISTS.length} lists in ${folder}, and every YouTube fix has code`);
