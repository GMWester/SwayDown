import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultChoice, describeChoice, estimateBytes, isPossible, rememberChoice } from '../../packages/core/src/choices.ts';
import { defaultSettings, type Preferences } from '../../packages/core/src/settings.ts';
import { readOptions } from '../../packages/core/src/video-options.ts';
import { copyProtected, dubbed, fourK, live, nothing, onlyCombined, short } from '../fixtures/info.ts';

const prefs = (change: Partial<Preferences> = {}): Preferences => ({ ...defaultSettings().downloads.last, ...change });
const options = (info = fourK()) => readOptions(info, 'smallest');
const key = (label: string) => options(dubbed()).subtitles.find((one) => one.label === label)!.key;

test('starts with a good picture, the original sound and no subtitles', () => {
  assert.deepEqual(defaultChoice(options(), prefs()), { video: '399', audio: ['251'], subtitles: [] });
  assert.deepEqual(defaultChoice(options(dubbed()), prefs()), { video: '137', audio: ['251-1'], subtitles: [] });
});

test('goes as high as asked, and no higher than there is', () => {
  assert.equal(defaultChoice(options(), prefs({ maxHeight: 4320 })).video, '401');
  assert.equal(defaultChoice(options(), prefs({ maxHeight: 720 })).video, '398');
  assert.equal(defaultChoice(options(), prefs({ maxHeight: 720, maxFps: 30 })).video, '136');
  assert.equal(defaultChoice(options(), prefs({ maxHeight: 100 })).video, '394', 'the smallest there is, rather than nothing');
  assert.equal(defaultChoice(options(short()), prefs({ maxHeight: 4320 })).video, '399');
  assert.equal(defaultChoice(options(dubbed()), prefs({ maxHeight: 1080, maxFps: 60, hdr: true })).video, '335');
});

test('never picks a computer-enlarged picture by itself', () => {
  assert.equal(defaultChoice(options(dubbed()), prefs({ maxHeight: 4320 })).video, '137');
});

test('sound only', () => {
  assert.deepEqual(defaultChoice(options(), prefs({ maxHeight: 'audio' })), { video: null, audio: ['251'], subtitles: [] });
});

test('takes the languages asked for, and the original when a video lacks them', () => {
  const audio = (...audioLanguages: string[]) => defaultChoice(options(dubbed()), prefs({ audioLanguages })).audio;
  assert.deepEqual(audio('original', 'ja'), ['251-1', '251-2']);
  assert.deepEqual(audio('en'), ['251-0'], 'English is close enough to English (US)');
  assert.deepEqual(audio('ko'), ['251-1']);
});

test('takes the kind of sound asked for when there is one', () => {
  const audio = (audioQuality: Preferences['audioQuality'], info = fourK()) =>
    defaultChoice(options(info), prefs({ audioQuality })).audio;
  assert.deepEqual(audio('surround'), ['258']);
  assert.deepEqual(audio('small'), ['249']);
  assert.deepEqual(audio('stable'), ['251-drc']);
  assert.deepEqual(audio('surround', dubbed()), ['251-1'], 'ordinary sound when there is no surround');
});

test('prefers written subtitles, and uses automatic ones only if allowed', () => {
  const subtitles = (languages: string[], automaticSubtitles: boolean) =>
    defaultChoice(options(dubbed()), prefs({ subtitleLanguages: languages, automaticSubtitles })).subtitles;
  assert.deepEqual(subtitles(['en'], true), [key('English')]);
  assert.deepEqual(subtitles(['es'], false), []);
  assert.deepEqual(subtitles(['es', 'fr'], true), [key('Spanish (automatic)'), key('French (automatic translation)')]);
});

test('remembering a choice and opening the same video again gives the same choice', () => {
  const again = (info: ReturnType<typeof fourK>, choice: Parameters<typeof rememberChoice>[1]) => {
    const video = options(info);
    assert.deepEqual(defaultChoice(video, rememberChoice(video, choice, prefs())), choice);
  };
  again(fourK(), { video: '136', audio: ['258'], subtitles: [] });
  again(fourK(), { video: null, audio: ['251-drc'], subtitles: [] });
  again(dubbed(), { video: '335', audio: ['251-1', '251-0'], subtitles: [key('English'), key('Spanish (automatic)')] });
  again(dubbed(), { video: '136', audio: ['251-2'], subtitles: [key('French (automatic translation)')] });
});

test('choosing the original is remembered as "the original", not as its language', () => {
  const remembered = rememberChoice(options(dubbed()), { video: '137', audio: ['251-1'], subtitles: [] }, prefs());
  assert.deepEqual(defaultChoice(options(fourK()), remembered).audio, ['251'], 'so an English video is not searched for Spanish');
});

test('every odd video gives a choice that can be carried out', () => {
  assert.deepEqual(defaultChoice(options(onlyCombined()), prefs()), { video: '18', audio: [], subtitles: [] });
  assert.deepEqual(defaultChoice(options(onlyCombined()), prefs({ maxHeight: 'audio' })), { video: '18', audio: [], subtitles: [] });
  for (const info of [copyProtected(), nothing(), live()]) {
    const choice = defaultChoice(options(info), prefs());
    assert.ok(choice.video === null || options(info).qualities.some(({ formatId }) => formatId === choice.video));
    assert.deepEqual(choice.audio, []);
  }
});

test('adds up the size, or admits it does not know', () => {
  assert.equal(estimateBytes(options(), { video: '399', audio: ['251'], subtitles: [] }), Math.round(129.61 * 1024 * 1024) + Math.round(9.73 * 1024 * 1024));
  const unknown = fourK();
  delete unknown.formats!.find(({ format_id }) => format_id === '251')!.filesize;
  assert.equal(estimateBytes(options(unknown), { video: '399', audio: ['251'], subtitles: [] }), null);
});

test('says in a few words what was chosen', () => {
  const say = (choice: Parameters<typeof describeChoice>[1], info = dubbed()) => describeChoice(options(info), choice);
  assert.equal(say({ video: '399', audio: ['251'], subtitles: [] }, fourK()), '1080p60');
  assert.equal(say({ video: null, audio: ['251'], subtitles: [] }, fourK()), 'Sound only');
  assert.equal(say({ video: '335', audio: ['251-1', '251-0'], subtitles: [key('English'), key('Spanish (automatic)')] }), '1080p60 HDR, Spanish and English, 2 subtitles');
  assert.equal(say({ video: '136', audio: ['251-2'], subtitles: [key('English')] }), '720p, Japanese, 1 subtitle');
});

test('notices when a choice is no longer there', () => {
  assert.equal(isPossible(options(), { video: '399', audio: ['251'], subtitles: [] }), true);
  assert.equal(isPossible(options(), { video: null, audio: ['251'], subtitles: [] }), true);
  for (const choice of [
    { video: 'gone', audio: ['251'], subtitles: [] },
    { video: '399', audio: ['gone'], subtitles: [] },
    { video: '399', audio: ['251'], subtitles: ['written:xx'] },
    { video: null, audio: [], subtitles: [] },
  ]) {
    assert.equal(isPossible(options(), choice), false, JSON.stringify(choice));
  }
});

test('what a video lacks does not change what is wanted next time', () => {
  const before = prefs({ maxHeight: 2160, audioLanguages: ['ja'], audioQuality: 'surround', subtitleLanguages: ['fr'], automaticSubtitles: true });
  const old = options(onlyCombined());
  assert.deepEqual(rememberChoice(old, defaultChoice(old, before), before), before, 'an old video in 240p, taken as offered');
  const limited = options(short());
  assert.deepEqual(rememberChoice(limited, defaultChoice(limited, before), before), before);

  // Changing one thing changes that one thing.
  const video = options(dubbed());
  const { audio, subtitles } = defaultChoice(video, before);
  const after = rememberChoice(video, { video: '136', audio, subtitles }, before);
  assert.deepEqual(after, { ...before, maxHeight: 720, maxFps: 30 });
});
