import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import vm from 'node:vm';
import { Blocker } from '../../apps/desktop/src/main/blocking/blocker.ts';
import { buildEngine, type EngineSource } from '../../apps/desktop/src/main/blocking/build-engine.ts';
import { FILTER_LISTS, ListStore } from '../../apps/desktop/src/main/blocking/lists.ts';
import { defaultSettings, type Settings } from '../../packages/core/src/settings.ts';

const project = join(import.meta.dirname, '../..');
const fixes = readFileSync(join(project, 'apps/desktop/assets/blocking/page-fixes.json'), 'utf8');
const WATCH = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ';

function make(folder = mkdtempSync(join(tmpdir(), 'sway-blocker-'))) {
  const bundled = mkdtempSync(join(tmpdir(), 'sway-bundled-'));
  for (const { id } of FILTER_LISTS) {
    const text = id === 'ublock-filters' ? readFileSync(join(project, 'tests/fixtures/lists/youtube.txt'), 'utf8') : `! ${id}\n||${id}.example^\n`;
    writeFileSync(join(bundled, `${id}.txt`), text);
  }
  const lists = new ListStore({ folder, bundled, fetch: async () => new Response('', { status: 500 }) });
  const built: EngineSource[] = [];
  const blocker = new Blocker({
    lists,
    folder,
    fixes,
    build: async (source) => {
      built.push(source);
      return buildEngine(source);
    },
  });
  return { blocker, built, folder };
}

const options = (change: Partial<Settings['blocking']> = {}) => ({ ...defaultSettings().blocking, ...change });
/** Some requests are cut off, others get an empty stand-in so the page does not notice. Neither reaches the ad server. */
const ask = (blocker: Blocker, url: string, type = 'xhr') =>
  blocker.decide({ url, type, page: WATCH }).action === 'allow' ? 'allow' : 'stopped';

test('blocks ads and lets YouTube work', async () => {
  const { blocker } = make();
  await blocker.start(options());
  for (const url of [
    'https://googleads.g.doubleclick.net/pagead/id',
    'https://www.youtube.com/pagead/interaction/?ai=x',
    'https://www.youtube.com/api/stats/ads?ver=2',
  ]) {
    assert.equal(ask(blocker, url), 'stopped', url);
  }
  for (const url of [
    'https://www.youtube.com/youtubei/v1/player?prettyPrint=false',
    'https://www.youtube.com/youtubei/v1/browse',
    'https://rr3---sn-x.googlevideo.com/videoplayback?itag=22',
    'https://i.ytimg.com/vi/x/hqdefault.jpg',
    // Without these two YouTube keeps no watch history, and custom feeds need it.
    'https://www.youtube.com/api/stats/playback?ns=yt',
    'https://www.youtube.com/api/stats/watchtime?ns=yt',
  ]) {
    assert.equal(ask(blocker, url), 'allow', url);
  }
  assert.equal(blocker.blocked, 3);
});

test('has working code for every YouTube fix in the lists', async () => {
  const { blocker } = make();
  await blocker.start(options());
  const { scripts } = blocker.forPage(WATCH);
  assert.ok(scripts.length > 50_000, `only ${scripts.length} characters of fixes`);
  new vm.Script(scripts);
  assert.deepEqual(blocker.missingFixes(WATCH), []);
});

test('the fixes leave nothing behind for the page to notice', async () => {
  const { blocker } = make();
  await blocker.start(options());
  const page = vm.createContext({});
  vm.runInContext('globalThis.before = Object.getOwnPropertyNames(globalThis).length', page);
  try {
    vm.runInContext(blocker.forPage(WATCH).scripts, page);
  } catch {
    // Outside a browser most fixes give up; only what they leave behind matters here.
  }
  const added = vm.runInContext('Object.getOwnPropertyNames(globalThis)', page) as string[];
  assert.equal(added.filter((name) => /safeSelf|scriptlet|proxyApply/i.test(name)).join(), '');
});

test('leaves every page that is not YouTube alone', async () => {
  const { blocker } = make();
  await blocker.start(options());
  assert.deepEqual(blocker.forPage('https://accounts.google.com/v3/signin/identifier'), { scripts: '', css: '' });
  const signIn = 'https://accounts.google.com/v3/signin/identifier';
  assert.equal(blocker.decide({ url: 'https://googleads.g.doubleclick.net/pagead/id', type: 'xhr', page: signIn }).action, 'allow');
});

test('switched off, it does nothing', async () => {
  const { blocker } = make();
  await blocker.start(options({ enabled: false }));
  assert.equal(ask(blocker, 'https://googleads.g.doubleclick.net/pagead/id'), 'allow');
  assert.deepEqual(blocker.forPage(WATCH), { scripts: '', css: '' });
  assert.equal(blocker.blocked, 0);
  await blocker.apply(options());
  assert.equal(ask(blocker, 'https://googleads.g.doubleclick.net/pagead/id'), 'stopped');
});

test('a person can add rules, allow something, and leave out a list', async () => {
  const { blocker } = make();
  await blocker.start(options());
  assert.equal(ask(blocker, 'https://easylist.example/a.js'), 'stopped');
  await blocker.apply(
    options({
      lists: { easylist: false },
      ownRules: [
        '! mine',
        '||annoying.example^',
        '@@||googleads.g.doubleclick.net/pagead/id',
        'www.youtube.com###shorts-shelf',
        '##+js(nonsense((',
        '||broken.example^$nosuchoption',
      ].join('\n'),
    }),
  );
  assert.equal(ask(blocker, 'https://annoying.example/a.js'), 'stopped');
  assert.equal(ask(blocker, 'https://googleads.g.doubleclick.net/pagead/id'), 'allow');
  assert.equal(ask(blocker, 'https://easylist.example/a.js'), 'allow');
  assert.equal(ask(blocker, 'https://www.youtube.com/pagead/interaction/?ai=x'), 'stopped', 'the rest keeps working');
  assert.match(blocker.forPage(WATCH).css, /#shorts-shelf/);
});

test('starts from the engine it saved, and rebuilds only when something changed', async () => {
  const first = make();
  await first.blocker.start(options());
  assert.equal(first.built.length, 1);
  const second = make(first.folder);
  await second.blocker.start(options());
  assert.equal(second.built.length, 0);
  assert.equal(ask(second.blocker, 'https://googleads.g.doubleclick.net/pagead/id'), 'stopped');
  await second.blocker.apply(options({ ownRules: '||new.example^' }));
  assert.equal(second.built.length, 1);
});

test('tells when the count changes', async () => {
  const { blocker } = make();
  await blocker.start(options());
  const heard: number[] = [];
  blocker.onCount((count) => heard.push(count));
  ask(blocker, 'https://googleads.g.doubleclick.net/pagead/id');
  ask(blocker, 'https://i.ytimg.com/vi/x/hqdefault.jpg');
  ask(blocker, 'https://googleads.g.doubleclick.net/pagead/id?2');
  assert.deepEqual(heard, [1, 2]);
});
