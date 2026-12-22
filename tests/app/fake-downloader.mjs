// Stands in for the downloader in app tests, where nothing may reach the real YouTube. It takes
// the same words and gives the same kind of answers, with tiny real files.

import { appendFileSync, copyFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { copyProtected, dubbed, fourK, live, onlyCombined } from '../fixtures/info.ts';

const media = (name) => join(import.meta.dirname, '../fixtures/media', name);
const args = process.argv.slice(2);
const after = (word) => args[args.indexOf(word) + 1];
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
appendFileSync(process.env.FAKE_LOG, `${JSON.stringify({ args, account: args.includes('--cookies') ? readFileSync(after('--cookies'), 'utf8') : null })}\n`);

const VIDEOS = {
  'aqz-KE-bpKQ': fourK,
  dubbedVideo: dubbed,
  jNQXAC9IVRw: onlyCombined,
  liveStream1: live,
  movieMovie1: copyProtected,
  privateVid1: () => ({ ...fourK(), id: 'privateVid1', title: 'Only for friends' }),
};

if (args.includes('--version')) {
  console.log('9999.1.1');
} else if (args.includes('--load-info-json')) {
  await fetchParts();
} else {
  describe(args.at(-1));
}

function describe(url) {
  const { searchParams, pathname } = new URL(url);
  if (args.includes('--flat-playlist')) {
    const count = Number(/(\d+)$/.exec(searchParams.get('list'))?.[1] ?? 3);
    const entries = Array.from({ length: count }, (_, i) => ({ id: `listed${i + 1}`, title: `Song ${i + 1}`, duration: 100 + i }));
    if (count > 2) entries[1] = { id: 'listed2', title: '[Private video]', duration: null };
    console.log(JSON.stringify({ title: 'Songs for the road', entries }));
    return;
  }
  const id = searchParams.get('v') ?? pathname.split('/').at(-1);
  if (id === 'privateVid1' && !args.includes('--cookies')) {
    console.error("ERROR: [youtube] privateVid1: Private video. Sign in if you've been granted access to this video. Use --cookies");
    process.exit(1);
  }
  const info = VIDEOS[id]?.() ?? { ...fourK(), id, title: `Video ${id}` };
  console.log(JSON.stringify({ ...info, webpage_url: `https://www.youtube.com/watch?v=${id}` }));
}

async function fetchParts() {
  const info = JSON.parse(readFileSync(after('--load-info-json'), 'utf8'));
  if (args.includes('--skip-download')) {
    for (const name of Object.keys(info.subtitles)) copyFileSync(media('en.srt'), `sub.${name}.srt`);
    return;
  }
  for (const id of after('-f').split(',')) {
    const format = info.formats.find(({ format_id }) => format_id === id);
    const total = format.filesize ?? format.filesize_approx ?? 1000;
    for (let step = 1; step <= 5; step += 1) {
      await wait(Number(process.env.FAKE_PACE ?? 20));
      console.log(`SWAY|${id}|downloading|${Math.round((total * step) / 5)}|${total}|NA|3250585.6|4`);
    }
    const [file, ending] = format.vcodec === 'none' ? ['sound-en.m4a', 'm4a'] : format.acodec === 'none' ? ['picture.mp4', 'mp4'] : ['combined.mp4', 'mp4'];
    copyFileSync(media(file), `${id}.${ending}`);
    console.log(`SWAY|${id}|finished|${total}|${total}|NA|NA|NA`);
  }
}
