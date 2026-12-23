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
// Links to videos carry the time they stop working, some hours from now.
const SOON = Math.round(Date.now() / 1000) + 6 * 3600;
const VIDEO = `https://rr3---sn-p5qlsn7l.googlevideo.com/videoplayback?expire=${SOON}&ei=x&ip=203.0.113.7&id=o-AbC&itag=399&source=youtube&requiressl=yes&mime=video%2Fmp4&c=WEB&n=x`;

function make(folder = mkdtempSync(join(tmpdir(), 'sway-blocker-')), moreRules = '') {
  const bundled = mkdtempSync(join(tmpdir(), 'sway-bundled-'));
  for (const { id } of FILTER_LISTS) {
    const text = id === 'ublock-filters' ? readFileSync(join(project, 'tests/fixtures/lists/youtube.txt'), 'utf8') : `! ${id}\n||${id}.example^\n`;
    writeFileSync(join(bundled, `${id}.txt`), id === 'ublock-quick-fixes' ? `${text}${moreRules}\n` : text);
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
    VIDEO,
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

test('the fixes add their work up, they do not multiply it', async () => {
  // Eight like the ones uBlock has for YouTube. Each looks at everything the page turns into text.
  const eight = Array.from({ length: 8 }, (_, n) => `www.youtube.com##+js(trusted-edit-inbound-object, JSON.stringify, 0, [?.nothing${n}]+={"a":1})`);
  const { blocker } = make(undefined, eight.join('\n'));
  await blocker.start(options());
  const page = vm.createContext({ console });
  // As much of a browser as they need to start.
  vm.runInContext(`globalThis.self = globalThis; globalThis.fetch = () => {};
    globalThis.EventTarget = class { addEventListener() {} removeEventListener() {} };
    globalThis.Request = class { clone() {} }; globalThis.XMLHttpRequest = class {};`, page);
  vm.runInContext(`globalThis.calls = 0; const plain = JSON.stringify; JSON.stringify = function (...values) { calls += 1; return plain.apply(JSON, values); };`, page);
  vm.runInContext(blocker.forPage(WATCH).scripts, page);
  assert.equal(vm.runInContext(`calls = 0; JSON.stringify({ some: 'thing' })`, page), '{"some":"thing"}');
  const calls = vm.runInContext('calls', page) as number;
  // One for each fix, and the page's own.
  assert.ok(calls >= 9 && calls <= 20, `one call of the page's became ${calls}`);

  // YouTube's player does this thousands of times in a row, and nothing can hide in a yes or a number.
  for (const [value, text] of [['undefined', undefined], ['true', 'true'], ['17', '17']] as const) {
    assert.equal(vm.runInContext(`calls = 0; JSON.stringify(${value})`, page), text);
    assert.equal(vm.runInContext('calls', page), 1, value);
  }
  assert.equal(vm.runInContext(`calls = 0; JSON.stringify('text')`, page), '"text"');
  assert.ok((vm.runInContext('calls', page) as number) >= 9, 'something could be in a text');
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

test('a list that would stop YouTube itself from working loses that rule, and only that one', async () => {
  const { blocker } = make(
    undefined,
    [
      '||googlevideo.com/videoplayback$xhr',
      // YouTube began to serve video from here as well in December 2026.
      '||c.youtube.com/videoplayback$xhr',
      '||googlevideo.com/videoplayback*ctier=L&$xhr',
      '||youtube.com/youtubei/v1/player',
      '||youtube.com/api/stats/watchtime',
      '||new-ads.example^',
    ].join('\n'),
  );
  await blocker.start(options());
  assert.equal(ask(blocker, VIDEO), 'allow');
  assert.equal(ask(blocker, VIDEO.replace('rr3---sn-p5qlsn7l.googlevideo.com', 'rr4---sn-2op5q5-52.c.youtube.com')), 'allow');
  assert.equal(ask(blocker, 'https://www.youtube.com/youtubei/v1/player?prettyPrint=false'), 'allow');
  assert.equal(ask(blocker, 'https://www.youtube.com/api/stats/watchtime?ns=yt'), 'allow');
  assert.equal(ask(blocker, `${VIDEO}&ctier=L&x`), 'stopped', 'a stream that is an ad still is one');
  assert.equal(ask(blocker, 'https://new-ads.example/x'), 'stopped');
});

test('rules this engine would misread are left out', async () => {
  // The first is word for word from uBlock's main list on 2026-12-22. Read wrongly, it blocks every
  // address with "de" in it, such as "videoplayback" and "desktop". The second is like it, for "ru":
  // that would hit a thumbnail here and there, whenever a video's id happens to hold those letters.
  const misread = String.raw`/^https:\/\/[0-9a-z]{6,12}\.(?:com|de|in)(?:\/[a-z]{2,10}){1,3}(?:\?id=\d+)?$/$script,xhr,3p,match-case,from=~edu|~gov,to=com|de|in,ipaddress=/^64\.120\.116\.15[34]$/`;
  const alike = misread.replaceAll('com|de|in', 'com|ru|in').replace('64', '65');
  const { blocker } = make(undefined, [misread, alike, '||new-ads.example^'].join('\n'));
  await blocker.start(options());
  for (const url of [VIDEO, 'https://www.youtube.com/s/desktop/1/index.js', 'https://yt3.ggpht.com/abcde=s88', 'https://www.gstatic.com/codec/decoder.js', 'https://i.ytimg.com/vi/aqzruKE-bpKQ/hqdefault.jpg']) {
    assert.equal(ask(blocker, url), 'allow', url);
    assert.equal(ask(blocker, url, 'script'), 'allow', url);
  }
  assert.equal(ask(blocker, 'https://new-ads.example/x'), 'stopped');
});

test('dropping harmful rules is quick, however many there are', async () => {
  // Alike enough for the engine to merge them into one, which then cannot be removed by name.
  const parts = ['/videoplayback', '/videoplayback?', '/videoplayback?expire', '/videoplayback?expire=', 'com/videoplayback', 'com/videoplayback?'];
  const { blocker } = make(undefined, parts.map((part) => `${part}$xhr`).join('\n'));
  const started = performance.now();
  await blocker.start(options());
  assert.equal(ask(blocker, VIDEO), 'allow');
  assert.ok(performance.now() - started < 3000, `took ${Math.round(performance.now() - started)} ms`);
});

test('a person may stop anything, even what YouTube needs', async () => {
  const { blocker } = make();
  await blocker.start(options({ ownRules: '||youtube.com/api/stats/watchtime' }));
  assert.equal(ask(blocker, 'https://www.youtube.com/api/stats/watchtime?ns=yt'), 'stopped');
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
