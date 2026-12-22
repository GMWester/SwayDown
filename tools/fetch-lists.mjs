// Puts a copy of every filter list into build/lists/, together with the finished engine for
// the default choices, so that a new SwayDown blocks from its first second.
//
//   node tools/fetch-lists.mjs

import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Blocker, engineFile, listsInUse } from '../apps/desktop/src/main/blocking/blocker.ts';
import { buildEngine, dropHarmfulRules, readLists } from '../apps/desktop/src/main/blocking/build-engine.ts';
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
writeFileSync(join(folder, engineFile(bundled, fixes, blocking)), buildEngine({ lists: texts, ownRules: '', fixes }));

// Every list has to do its part. One in a format the engine cannot read would load and do nothing.
for (const { id } of FILTER_LISTS) {
  const { networkFilters, cosmeticFilters } = readLists([await bundled.load(id)], true).getFilters();
  const working = networkFilters.filter((rule) => !/^(127\.0\.0\.1|0\.0\.0\.0)\s/.test(rule.toString())).length + cosmeticFilters.length;
  console.log(`${id.padEnd(20)} ${String(working).padStart(6)} rules`);
  if (working < 20) throw new Error(`${id} has hardly any rules this engine can use`);
}

const dropped = dropHarmfulRules(readLists(texts, true));
if (dropped.length) console.log(`Dropped because YouTube would not work with them:\n  ${dropped.join('\n  ')}`);

const blocker = new Blocker({ lists: bundled, folder: join('build', 'lists-check'), prebuilt: folder, fixes, build: async () => { throw new Error('the finished engine was not used'); } });
await blocker.start(blocking);
const page = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ';
const missing = blocker.missingFixes(page);
const through = ['https://googleads.g.doubleclick.net/pagead/id', 'https://www.youtube.com/pagead/interaction/', 'https://www.youtube.com/api/stats/ads?ver=2&event=2'].filter(
  (url) => blocker.decide({ url, type: 'xhr', page }).action === 'allow',
);
rmSync(join('build', 'lists-check'), { recursive: true, force: true });
if (missing.length) throw new Error(`page-fixes.json is too old. The lists use: ${missing.join(', ')}`);
if (through.length) throw new Error(`These ads get through: ${through.join(', ')}`);
console.log(`${FILTER_LISTS.length} lists in ${folder}, and every YouTube fix has code`);
