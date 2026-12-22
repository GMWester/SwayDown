import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chaptersText, mkvArguments, threeLetterLanguage } from '../../packages/core/src/mkv.ts';

const about = { title: 'A = "title"', channel: 'Someone', date: '20141110', url: 'https://www.youtube.com/watch?v=x' };

/** The value that follows a word in the list, every time it occurs. */
const after = (list: string[], word: string) => list.flatMap((item, i) => (item === word ? [list[i + 1]] : []));

test('puts picture, languages and subtitles into one file, each with its name', () => {
  const args = mkvArguments(
    [
      { path: 'v.mp4', kind: 'video' },
      { path: 'a.webm', kind: 'audio', language: 'es-419', label: 'Spanish (Latin America) (original)' },
      { path: 'b.webm', kind: 'audio', language: 'en-US', label: 'English (United States)' },
      { path: 's.srt', kind: 'subtitle', language: 'pt-BR', label: 'Portuguese (Brazil)' },
    ],
    about,
    'chapters.txt',
    'out.mkv',
  );
  assert.deepEqual(after(args, '-i'), ['v.mp4', 'a.webm', 'b.webm', 's.srt', 'chapters.txt']);
  assert.deepEqual(after(args, '-map'), ['0:v:0', '1:a:0', '2:a:0', '3:s:0']);
  assert.deepEqual(after(args, '-map_chapters'), ['4']);
  assert.deepEqual(after(args, '-c'), ['copy'], 'nothing is converted, so nothing gets worse');
  assert.deepEqual(after(args, '-metadata:s:a:0'), ['language=spa', 'title=Spanish (Latin America) (original)']);
  assert.deepEqual(after(args, '-metadata:s:a:1'), ['language=eng', 'title=English (United States)']);
  assert.deepEqual(after(args, '-metadata:s:s:0'), ['language=por', 'title=Portuguese (Brazil)']);
  assert.deepEqual([after(args, '-disposition:a:0'), after(args, '-disposition:a:1'), after(args, '-disposition:s:0')], [['default'], ['0'], ['0']]);
  assert.deepEqual(after(args, '-metadata'), ['title=A = "title"', 'artist=Someone', 'date=2014-11-10', 'comment=https://www.youtube.com/watch?v=x']);
  assert.equal(args.at(-1), 'out.mkv');
});

test('takes picture and sound from one file when they came in one piece', () => {
  const args = mkvArguments([{ path: 'v.mp4', kind: 'both' }], { ...about, channel: null, date: null }, null, 'out.mkv');
  assert.deepEqual(after(args, '-map'), ['0:v:0', '0:a:0']);
  assert.deepEqual(after(args, '-map_chapters'), []);
  assert.deepEqual(after(args, '-metadata'), ['title=A = "title"', 'comment=https://www.youtube.com/watch?v=x']);
});

test('sound alone works too, in a language nobody noted', () => {
  const args = mkvArguments([{ path: 'a.webm', kind: 'audio', language: null, label: 'Original sound' }], about, null, 'out.mkv');
  assert.deepEqual(after(args, '-map'), ['0:a:0']);
  assert.deepEqual(after(args, '-metadata:s:a:0'), ['title=Original sound']);
});

test('names languages the way video files do', () => {
  assert.deepEqual(['en', 'en-GB', 'de', 'zh-Hans', 'yue', 'fil', 'es-419-desc', 'xx', ''].map(threeLetterLanguage), ['eng', 'eng', 'deu', 'zho', 'yue', 'fil', 'spa', null, null]);
});

test('writes chapters so that no title can break the file', () => {
  assert.equal(
    chaptersText([
      { start: 0, end: 60.5, title: 'One; two = three #4 \\ five' },
      { start: 60.5, end: 635, title: 'Line\nbreak' },
    ]),
    [
      ';FFMETADATA1',
      '[CHAPTER]', 'TIMEBASE=1/1000', 'START=0', 'END=60500', 'title=One\\; two \\= three \\#4 \\\\ five',
      '[CHAPTER]', 'TIMEBASE=1/1000', 'START=60500', 'END=635000', 'title=Line break',
      '',
    ].join('\n'),
  );
});
