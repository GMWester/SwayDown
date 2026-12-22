import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanLink, cleanText } from '../../packages/core/src/clean-links.ts';

const links: [why: string, shared: string, plain: string][] = [
  ['a shared video', 'https://youtu.be/aqz-KE-bpKQ?si=AbC123', 'https://www.youtube.com/watch?v=aqz-KE-bpKQ'],
  ['a chosen start time', 'https://youtu.be/aqz-KE-bpKQ?si=x&t=42', 'https://www.youtube.com/watch?v=aqz-KE-bpKQ&t=42'],
  ['a video inside a playlist', 'https://youtu.be/aqz-KE-bpKQ?list=PL123&si=x', 'https://www.youtube.com/watch?v=aqz-KE-bpKQ&list=PL123'],
  ['a phone link with campaign tags', 'https://m.youtube.com/watch?v=aqz-KE-bpKQ&pp=x&feature=share&utm_source=y', 'https://www.youtube.com/watch?v=aqz-KE-bpKQ'],
  ['a tag nobody has seen yet, on a watch page', 'https://www.youtube.com/watch?v=aqz-KE-bpKQ&brandnewtracker=1', 'https://www.youtube.com/watch?v=aqz-KE-bpKQ'],
  ['a link to one comment', 'https://www.youtube.com/watch?v=aqz-KE-bpKQ&lc=Ugx1&si=x', 'https://www.youtube.com/watch?v=aqz-KE-bpKQ&lc=Ugx1'],
  ['a playlist', 'https://youtube.com/playlist?list=PL123&si=x', 'https://www.youtube.com/playlist?list=PL123'],
  ['an invitation to edit a playlist', 'https://youtube.com/playlist?list=PL123&jct=tok&si=x', 'https://www.youtube.com/playlist?list=PL123&jct=tok'],
  ['a short', 'https://youtube.com/shorts/aqz-KE-bpKQ?si=x&feature=share', 'https://www.youtube.com/shorts/aqz-KE-bpKQ'],
  ['a live stream', 'https://www.youtube.com/live/aqz-KE-bpKQ?si=x&t=5', 'https://www.youtube.com/live/aqz-KE-bpKQ?t=5'],
  ['a channel', 'https://youtube.com/@name?si=x', 'https://www.youtube.com/@name'],
  ['a search page keeps its search', 'https://www.youtube.com/results?search_query=big+buck&sp=EgI&utm_medium=z', 'https://www.youtube.com/results?search_query=big+buck&sp=EgI'],
  ['YouTube Music stays YouTube Music', 'https://music.youtube.com/watch?v=aqz-KE-bpKQ&si=x', 'https://music.youtube.com/watch?v=aqz-KE-bpKQ'],
  ['an insecure link', 'http://www.youtube.com/watch?v=aqz-KE-bpKQ', 'https://www.youtube.com/watch?v=aqz-KE-bpKQ'],
  ['a link that is already plain', 'https://www.youtube.com/watch?v=aqz-KE-bpKQ', 'https://www.youtube.com/watch?v=aqz-KE-bpKQ'],
  ['a part of the page', 'https://www.youtube.com/@name/about?si=x#top', 'https://www.youtube.com/@name/about#top'],
  ['another site is left alone', 'https://example.com/?si=keep&utm_source=keep', 'https://example.com/?si=keep&utm_source=keep'],
  ['something that is not a link', 'not a link', 'not a link'],
];

for (const [why, shared, plain] of links) {
  test(`cleans ${why}`, () => assert.equal(cleanLink(shared), plain));
}

test('cleans the YouTube link inside another site\'s share address', () => {
  assert.equal(
    cleanLink('https://www.facebook.com/dialog/share?app_id=1&href=https%3A%2F%2Fyoutu.be%2Faqz-KE-bpKQ%3Fsi%3Dx'),
    'https://www.facebook.com/dialog/share?app_id=1&href=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3Daqz-KE-bpKQ',
  );
  assert.equal(
    cleanLink('https://twitter.com/intent/tweet?url=https%3A//youtu.be/aqz-KE-bpKQ%3Fsi%3Dx&text=Look%20at%20this'),
    'https://twitter.com/intent/tweet?url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3Daqz-KE-bpKQ&text=Look+at+this',
  );
});

test('cleans links inside text and leaves the words alone', () => {
  assert.equal(
    cleanText('see https://youtu.be/aqz-KE-bpKQ?si=x, and (https://youtube.com/playlist?list=PL123&si=y). ok?'),
    'see https://www.youtube.com/watch?v=aqz-KE-bpKQ, and (https://www.youtube.com/playlist?list=PL123). ok?',
  );
});

test('cleans an embed snippet without breaking its HTML', () => {
  assert.equal(
    cleanText('<iframe src="https://www.youtube.com/embed/aqz-KE-bpKQ?si=x&amp;start=5" title="a &amp; b"></iframe>'),
    '<iframe src="https://www.youtube.com/embed/aqz-KE-bpKQ?start=5" title="a &amp; b"></iframe>',
  );
  assert.equal(
    cleanText('src="https://www.youtube.com/embed/aqz-KE-bpKQ?start=5&amp;end=9&amp;si=x"'),
    'src="https://www.youtube.com/embed/aqz-KE-bpKQ?start=5&amp;end=9"',
  );
});

test('text without a YouTube link comes back untouched, character for character', () => {
  const text = 'a &amp; b\r\n\thttps://example.com/?si=1 \u{1F600} youtube.com';
  assert.equal(cleanText(text), text);
});
