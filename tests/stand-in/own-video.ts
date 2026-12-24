// YouTube's own phone page, with data and a video of ours in it. Its code comes from YouTube, so this shows
// what YouTube really does, though nobody watches anything and YouTube has nobody to ask for a sign-in.

import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import type { Answer, Request } from './internet.ts';

export const START = 'https://m.youtube.com/';
/** In seconds. */
export const LENGTH = 12;

const film = readFileSync(new URL('../fixtures/media/wide.webm', import.meta.url));
const bar = readFileSync(new URL('../fixtures/phone-guide.json', import.meta.url), 'utf8');

/**
 * YouTube's start page as a phone with Firefox gets it. YouTube puts it together in more than one way, and
 * only one of them can be turned into the page of a video.
 */
export async function startPage(): Promise<string> {
  const agent = 'Mozilla/5.0 (Android 14; Mobile; rv:162.0) Gecko/162.0 Firefox/162.0';
  for (let tries = 1; ; tries += 1) {
    const home = await (await fetch(START, { headers: { 'user-agent': agent, 'accept-language': 'en' } })).text();
    try {
      videoPage(home, 'none');
      return home;
    } catch (problem) {
      const at = home.indexOf('ytInitialData');
      if (tries === 6) throw new Error(`${(problem as Error).message}. It has ${home.length} characters, and there: ${at < 0 ? home.slice(0, 300) : home.slice(at - 40, at + 160)}`);
      await new Promise((done) => setTimeout(done, 1000 * tries));
    }
  }
}

const words = (text: string) => ({ runs: [{ text }] });
const toVideo = (id: string) => ({ watchEndpoint: { videoId: id }, commandMetadata: { webCommandMetadata: { url: `/watch?v=${id}`, webPageType: 'WEB_PAGE_TYPE_WATCH', rootVe: 3832 } } });
const toChannel = { browseEndpoint: { browseId: 'UCours', canonicalBaseUrl: '/@ours' }, commandMetadata: { webCommandMetadata: { url: '/@ours', webPageType: 'WEB_PAGE_TYPE_CHANNEL', rootVe: 3611 } } };

const player = (id: string) => ({
  responseContext: {},
  playabilityStatus: { status: 'OK', playableInEmbed: true },
  videoDetails: { videoId: id, title: `Video ${id}`, lengthSeconds: String(LENGTH), channelId: 'UCours', shortDescription: 'Ours', thumbnail: { thumbnails: [] }, allowRatings: true, viewCount: '1', author: 'A channel', isPrivate: false, isLiveContent: false },
  streamingData: {
    expiresInSeconds: '21540',
    formats: [{ itag: 43, url: `${START}film.webm`, mimeType: 'video/webm; codecs="vp9, opus"', bitrate: 250000, width: 320, height: 180, lastModified: '1', contentLength: String(film.length), quality: 'medium', fps: 30, qualityLabel: '360p', projectionType: 'RECTANGULAR', averageBitrate: 250000, audioQuality: 'AUDIO_QUALITY_LOW', approxDurationMs: String(LENGTH * 1000), audioSampleRate: '48000', audioChannels: 1 }],
  },
});

const beside = (id: string) => ({
  responseContext: {},
  currentVideoEndpoint: toVideo(id),
  contents: {
    singleColumnWatchNextResults: {
      results: {
        results: {
          contents: [
            { slimVideoMetadataSectionRenderer: { videoId: id, contents: [{ slimVideoInformationRenderer: { title: words(`Video ${id}`), expandedSubtitle: words('1 view') } }, { slimOwnerRenderer: { title: words('A channel'), navigationEndpoint: toChannel, thumbnail: { thumbnails: [] } } }] } },
            { itemSectionRenderer: { sectionIdentifier: 'related-items', contents: Array.from({ length: 8 }, (_, at) => ({ videoWithContextRenderer: { videoId: `related000${at}`, headline: words(`Related ${at}`), lengthText: words('5:00'), navigationEndpoint: toVideo(`related000${at}`), thumbnail: { thumbnails: [{ url: 'https://i.ytimg.com/none.jpg', width: 320, height: 180 }] }, shortBylineText: words('A channel') } })) } },
          ],
        },
      },
    },
  },
  playerOverlays: { playerOverlayRenderer: { decoratedPlayerBarRenderer: { decoratedPlayerBarRenderer: { playerBar: { multiMarkersPlayerBarRenderer: { markersMap: [{ key: 'DESCRIPTION_CHAPTERS', value: { chapters: [0, 5, 9].map((start) => ({ chapterRenderer: { title: { simpleText: `At ${start}` }, timeRangeStartMillis: start * 1000 } })) } }] } } } } } },
});

/** The start page turned into the page of a video. */
export function videoPage(home: string, id: string): string {
  const change = (what: string, from: RegExp, to: string) => {
    if (!from.test(page)) throw new Error(`YouTube's page is built differently now: ${what} was not found`);
    page = page.replace(from, () => to);
  };
  let page = home;
  change('its data', /var ytInitialData = '.*?';/s, `var ytInitialData = ${JSON.stringify(JSON.stringify(beside(id))).replaceAll('<', '\\u003c')};`);
  change('its video', /var ytInitialPlayerResponse = null;/, `var ytInitialPlayerResponse = ${JSON.stringify(player(id))};`);
  change('its kind', /window\['ytPageType'\] = "browse";/, 'window["ytPageType"] = "watch";');
  change('its command', /window\['ytCommand'\] = \{.*?\};window/s, `window['ytCommand'] = ${JSON.stringify(toVideo(id))};window`);
  change('its address', /window\['ytUrl'\] = [^;]*;/, `window['ytUrl'] = ${JSON.stringify(`/watch?v=${id}`)};`);
  // As phones with Firefox are told.
  return page.replace('ytcfg.set({', 'ytcfg.set({"MWEB_CUSTOM_CONTROL":true,');
}

/** Answers what the page asks for besides itself. Nothing for what only YouTube has: its code, which is the same for everybody. */
export function own({ url, headers, body }: Pick<Request, 'url' | 'headers'> & { body: Buffer | null }): Answer | undefined {
  if (!/(^|\.)youtube\.com$/.test(url.hostname)) return undefined;
  if (url.pathname === '/film.webm') {
    const [, from = '0', to] = /bytes=(\d+)-(\d*)/.exec(headers.range ?? '') ?? [];
    const end = to ? Number(to) : film.length - 1;
    return {
      status: headers.range ? 206 : 200,
      headers: { 'content-type': 'video/webm', 'accept-ranges': 'bytes', 'access-control-allow-origin': '*', ...(headers.range && { 'content-range': `bytes ${from}-${end}/${film.length}` }) },
      body: film.subarray(Number(from), end + 1),
    };
  }
  if (!url.pathname.startsWith('/youtubei/')) return undefined;
  const asked = body?.length ? (JSON.parse((body[0] === 0x1f ? gunzipSync(body) : body).toString()) as { videoId?: string }) : {};
  const json = (answer: unknown): Answer => ({ headers: { 'content-type': 'application/json' }, body: typeof answer === 'string' ? answer : JSON.stringify(answer) });
  if (url.pathname.endsWith('/guide')) return json(bar);
  if (url.pathname.endsWith('/player')) return json(player(asked.videoId ?? 'none'));
  if (url.pathname.endsWith('/next')) return json(beside(asked.videoId ?? 'none'));
  return json({ responseContext: {} });
}
