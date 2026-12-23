import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseYouTubeUrl, playlistUrl, watchPath, watchUrl } from '../../packages/core/src/youtube-url.ts';

const video = (videoId: string, playlistId?: string) =>
  playlistId ? { kind: 'video', videoId, playlistId } : { kind: 'video', videoId };

const cases: [address: string, expected: unknown][] = [
  ['https://www.youtube.com/watch?v=aqz-KE-bpKQ', video('aqz-KE-bpKQ')],
  ['https://m.youtube.com/watch?app=desktop&v=aqz-KE-bpKQ&t=10', video('aqz-KE-bpKQ')],
  ['https://www.youtube.com/watch?v=aqz-KE-bpKQ&list=PL123', video('aqz-KE-bpKQ', 'PL123')],
  ['https://music.youtube.com/watch?v=aqz-KE-bpKQ', video('aqz-KE-bpKQ')],
  ['https://youtu.be/aqz-KE-bpKQ?si=x', video('aqz-KE-bpKQ')],
  ['http://youtu.be/aqz-KE-bpKQ', video('aqz-KE-bpKQ')],
  ['https://www.youtube.com/shorts/aqz-KE-bpKQ', video('aqz-KE-bpKQ')],
  ['https://www.youtube.com/live/aqz-KE-bpKQ?si=x', video('aqz-KE-bpKQ')],
  ['https://www.youtube.com/embed/aqz-KE-bpKQ', video('aqz-KE-bpKQ')],
  ['https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ', video('aqz-KE-bpKQ')],
  ['https://www.youtube.com/playlist?list=PL123', { kind: 'playlist', playlistId: 'PL123' }],
  ['https://www.youtube.com/@name', { kind: 'other' }],
  ['https://www.youtube.com/', { kind: 'other' }],
  ['https://www.youtube.com/watch', { kind: 'other' }],
];

for (const [address, expected] of cases) {
  test(`reads ${address}`, () => assert.deepEqual(parseYouTubeUrl(address), expected));
}

for (const address of [
  'https://example.com/watch?v=aqz-KE-bpKQ',
  'https://youtube.com.example.com/watch?v=aqz-KE-bpKQ',
  'https://notyoutube.com/watch?v=aqz-KE-bpKQ',
  'ftp://youtube.com/watch?v=aqz-KE-bpKQ',
  'aqz-KE-bpKQ',
  '',
]) {
  test(`is not a YouTube address: "${address}"`, () => assert.equal(parseYouTubeUrl(address), null));
}

test('ignores ids that could not be real', () => {
  assert.deepEqual(parseYouTubeUrl('https://www.youtube.com/watch?v=a b"c'), { kind: 'other' });
  assert.deepEqual(parseYouTubeUrl('https://www.youtube.com/watch?v=aqz-KE-bpKQ&list=../x'), video('aqz-KE-bpKQ'));
});

test('builds the plain addresses', () => {
  assert.equal(watchUrl('aqz-KE-bpKQ'), 'https://www.youtube.com/watch?v=aqz-KE-bpKQ');
  assert.equal(playlistUrl('PL123'), 'https://www.youtube.com/playlist?list=PL123');
});

test('the page that plays a video is found in every form of its address', () => {
  const { videos } = JSON.parse(readFileSync(new URL('../fixtures/addresses.json', import.meta.url), 'utf8')) as { videos: { address: string; page: string | null }[] };
  for (const { address, page } of videos) assert.equal(watchPath(address), page, address);
});
