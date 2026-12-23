// Turns filter lists into something that can answer in microseconds. This takes most of a
// second, so the app does it on another thread and keeps the result.

import { createHash } from 'node:crypto';
import { FiltersEngine, Request } from '@ghostery/adblocker';

export interface EngineSource {
  lists: string[];
  ownRules: string;
  /** The code behind the lists' page fixes, as JSON. */
  fixes: string;
}

export type BuildEngine = (source: EngineSource) => Promise<Uint8Array>;

export function buildEngine({ lists, ownRules, fixes }: EngineSource): Uint8Array {
  const engine = readLists(lists);
  dropHarmfulRules(engine);
  // Added afterwards: a person may stop anything, even what YouTube needs.
  if (ownRules.trim()) engine.updateFromDiff({ added: ownRules.split('\n') });
  engine.updateResources(fixes, createHash('sha256').update(fixes).digest('hex'));
  return engine.serialize();
}

/**
 * Rules with options this engine does not know. Most of those it skips by itself. But these take
 * a pattern in slashes as their value, and it mistakes that for the end of the rule: what is left
 * then blocks every address with a certain two letters in it.
 */
const MISREAD = /[$,](?:ipaddress|header|requestheader|responseheader|replace|uritransform|urlskip|removeparam|permissions|method)=/;

export function readLists(lists: string[], debug = false): FiltersEngine {
  const rules = lists
    .join('\n')
    .split('\n')
    .filter((line) => !MISREAD.test(line) || line.includes('#'));
  // Rules that make no sense to the engine are left out; they never stop the others. It would
  // also merge rules that are alike, and a merged rule can no longer be removed.
  return FiltersEngine.parse(rules.join('\n'), { enableCompression: false, enableOptimizations: false, debug });
}

// Links to videos carry the time they stop working. uBlock is wary of times that make no sense.
const soon = () => Math.round(Date.now() / 1000) + 6 * 3600;
const video = (server = 'rr3---sn-p5qlsn7l.googlevideo.com') =>
  `https://${server}/videoplayback?expire=${soon()}&ei=x&ip=203.0.113.7&id=o-AbC&itag=399&source=youtube&requiressl=yes&mime=video%2Fmp4&c=WEB&n=x`;

/** Ordinary requests without which there is no YouTube: the video, the page and its data, and watch history. */
const needed = (): [type: 'xhr' | 'media' | 'script' | 'stylesheet' | 'image' | 'subFrame', url: string][] => [
  ['xhr', video()],
  ['xhr', `${video()}&sabr=1&rqh=1&rn=1`],
  ['media', video()],
  ['xhr', video('rr4---sn-2op5q5-52.c.youtube.com')],
  ['media', video('rr4---sn-2op5q5-52.c.youtube.com')],
  ['xhr', 'https://www.youtube.com/youtubei/v1/player?prettyPrint=false'],
  ['xhr', 'https://www.youtube.com/youtubei/v1/next?prettyPrint=false'],
  ['xhr', 'https://www.youtube.com/youtubei/v1/browse?prettyPrint=false'],
  ['xhr', 'https://www.youtube.com/youtubei/v1/search?prettyPrint=false'],
  ['xhr', 'https://www.youtube.com/youtubei/v1/guide?prettyPrint=false'],
  ['xhr', 'https://www.youtube.com/api/timedtext?v=x&lang=en&fmt=json3'],
  ['xhr', 'https://www.youtube.com/api/stats/playback?ns=yt&el=detailpage'],
  ['xhr', 'https://www.youtube.com/api/stats/watchtime?ns=yt&el=detailpage'],
  ['xhr', 'https://s.youtube.com/api/stats/watchtime?ns=yt&el=detailpage'],
  ['script', 'https://www.youtube.com/s/player/e03ac44d/player_ias.vflset/en_US/base.js'],
  ['script', 'https://www.youtube.com/s/_/ytmainappweb/_/js/k=ytmainappweb.kevlar_base'],
  ['stylesheet', 'https://www.youtube.com/s/desktop/17af9725/cssbin/www-main-desktop-watch-page-skeleton.css'],
  ['image', 'https://i.ytimg.com/vi/aqz-KE-bpKQ/hqdefault.jpg'],
  ['image', 'https://yt3.ggpht.com/ytc/x=s88-c-k-c0x00ffffff-no-rj'],
  ['subFrame', 'https://www.youtube.com/live_chat?continuation=x'],
];

const PAGES = ['www', 'm', 'music'].map((host) => `https://${host}.youtube.com/watch?v=aqz-KE-bpKQ`);

/**
 * Lists update themselves, and this engine is not the one their authors test with. A rule that
 * would stop YouTube itself from working is dropped, so that no update can break the app
 * overnight. Returns the dropped rules.
 */
export function dropHarmfulRules(engine: FiltersEngine): string[] {
  const harmful = new Map<number, string>();
  const requests = PAGES.flatMap((page) =>
    needed().map(([type, url]) => Request.fromRawDetails({ url, type, sourceUrl: page })),
  );
  const stopped = (request: Request) => {
    const { match, redirect } = engine.match(request);
    return match || redirect !== undefined;
  };
  for (const request of requests.filter(stopped)) {
    for (const rule of engine.matchAll(request)) if (!rule.isException()) harmful.set(rule.getId(), rule.toString());
  }
  if (harmful.size) engine.update({ removedNetworkFilters: [...harmful.keys()] });
  return [...harmful.values()];
}
