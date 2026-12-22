// Turns what somebody chose last time into a choice for the next video, and back.

import type { Preferences } from './settings.ts';
import type { AudioTrack, Choice, SubtitleTrack, VideoOptions, VideoQuality } from './video-options.ts';

/** Stands for whatever language a video was made in. */
const ORIGINAL = 'original';

export function defaultChoice(options: VideoOptions, prefs: Preferences): Choice {
  const soundOnly = prefs.maxHeight === 'audio' && options.audio.length > 0;
  return {
    video: soundOnly ? null : (chooseQuality(options.qualities, prefs)?.formatId ?? null),
    audio: chooseAudio(options.audio, prefs),
    subtitles: chooseSubtitles(options.subtitles, prefs),
  };
}

/**
 * The preferences for next time. Only what somebody actually changed counts: a video that has
 * nothing better than 240p must not turn 240p into a wish.
 */
export function rememberChoice(options: VideoOptions, choice: Choice, before: Preferences): Preferences {
  const offered = defaultChoice(options, before);
  const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((one) => b.includes(one));
  return {
    ...before,
    ...(choice.video === offered.video ? {} : pictureWish(options, choice)),
    ...(same(choice.audio, offered.audio) ? {} : soundWish(options, choice)),
    ...(same(choice.subtitles, offered.subtitles) ? {} : subtitleWish(options, choice)),
  };
}

function pictureWish(options: VideoOptions, choice: Choice): Partial<Preferences> {
  const quality = options.qualities.find(({ formatId }) => formatId === choice.video);
  return quality ? { maxHeight: quality.lines, maxFps: quality.fps > 30 ? 60 : 30, hdr: quality.hdr } : { maxHeight: 'audio' };
}

function soundWish(options: VideoOptions, choice: Choice): Partial<Preferences> {
  const picked = options.audio.flatMap((track) =>
    track.qualities.filter(({ formatId }) => choice.audio.includes(formatId)).map((sound) => ({ track, sound })),
  );
  const [first] = picked;
  if (!first) return {};
  const { track, sound } = first;
  const smallest = track.qualities.filter(({ kind }) => kind === 'normal').at(-1);
  return {
    audioLanguages: picked.map(({ track: { original, language } }) => (original ? ORIGINAL : (language ?? ORIGINAL))),
    audioQuality: sound.kind !== 'normal' ? sound.kind : sound === smallest && sound !== track.qualities[0] ? 'small' : 'best',
  };
}

function subtitleWish(options: VideoOptions, choice: Choice): Partial<Preferences> {
  const chosen = options.subtitles.filter(({ key }) => choice.subtitles.includes(key));
  return {
    subtitleLanguages: chosen.map(({ language }) => language),
    ...(chosen.length ? { automaticSubtitles: chosen.some(({ automatic }) => automatic) } : {}),
  };
}

/** Whether a video still has everything that was chosen. What it offers can change from day to day. */
export function isPossible(options: VideoOptions, choice: Choice): boolean {
  const sounds = options.audio.flatMap(({ qualities }) => qualities);
  return (
    (choice.video !== null || choice.audio.length > 0) &&
    (choice.video === null || options.qualities.some(({ formatId }) => formatId === choice.video)) &&
    choice.audio.every((id) => sounds.some(({ formatId }) => formatId === id)) &&
    choice.subtitles.every((wanted) => options.subtitles.some(({ key }) => key === wanted))
  );
}

/** A few words about a choice, such as "1080p60, Spanish and English, 2 subtitles". */
export function describeChoice(options: VideoOptions, choice: Choice): string {
  const quality = options.qualities.find(({ formatId }) => formatId === choice.video);
  const tracks = options.audio.filter(({ qualities }) => qualities.some(({ formatId }) => choice.audio.includes(formatId)));
  const languages = tracks.map(({ label }) => label.replace(/ \((original|[^)]*)\)/g, ''));
  const count = choice.subtitles.length;
  return [
    quality?.label ?? 'Sound only',
    ...(tracks.length > 1 || tracks.some(({ original }) => !original) ? [and.format(new Set(languages))] : []),
    ...(count ? [count === 1 ? '1 subtitle' : `${count} subtitles`] : []),
  ].join(', ');
}

const and = new Intl.ListFormat('en', { type: 'conjunction' });

/** The size of the finished file, or null when YouTube did not say. */
export function estimateBytes(options: VideoOptions, choice: Choice): number | null {
  const sizes = [
    ...options.qualities.filter(({ formatId }) => formatId === choice.video),
    ...options.audio.flatMap(({ qualities }) => qualities).filter(({ formatId }) => choice.audio.includes(formatId)),
  ].map(({ bytes }) => bytes);
  return sizes.includes(null) || !sizes.length ? null : sizes.reduce<number>((sum, bytes) => sum + (bytes ?? 0), 0);
}

function chooseQuality(qualities: VideoQuality[], prefs: Preferences): VideoQuality | undefined {
  const real = qualities.filter(({ upscaled }) => !upscaled);
  const all = real.length ? real : qualities;
  const most = prefs.maxHeight === 'audio' ? Infinity : prefs.maxHeight;
  // Best first, so the first that fits is the one. Rather a little less smooth than none at all.
  return (
    all.find(({ lines, fps, hdr }) => lines <= most && fps <= prefs.maxFps && (prefs.hdr || !hdr)) ??
    all.find(({ lines, hdr }) => lines <= most && (prefs.hdr || !hdr)) ??
    all.find(({ lines }) => lines <= most) ??
    all.at(-1)
  );
}

function chooseAudio(tracks: AudioTrack[], prefs: Preferences): string[] {
  const original = tracks.find((track) => track.original);
  const wanted = (prefs.audioLanguages.length ? prefs.audioLanguages : [ORIGINAL])
    .map((language) => (language === ORIGINAL ? original : findLanguage(tracks, language)))
    .filter((track) => track !== undefined);
  const chosen = wanted.length ? wanted : original ? [original] : [];
  return [...new Set(chosen)].flatMap((track) => {
    const normal = track.qualities.filter(({ kind }) => kind === 'normal');
    const quality =
      prefs.audioQuality === 'best'
        ? normal[0]
        : prefs.audioQuality === 'small'
          ? normal.toSorted((a, b) => a.kbps - b.kbps)[0]
          : track.qualities.find(({ kind }) => kind === prefs.audioQuality);
    return (quality ?? normal[0] ?? track.qualities[0])?.formatId ?? [];
  });
}

function chooseSubtitles(tracks: SubtitleTrack[], prefs: Preferences): string[] {
  const allowed = tracks.filter(({ automatic }) => prefs.automaticSubtitles || !automatic);
  // Written ones come first in the list, then automatic ones, then translations.
  const found = prefs.subtitleLanguages.map((language) => findLanguage(allowed, language)).filter((track) => track !== undefined);
  return [...new Set(found.map(({ key }) => key))];
}

/** The track in exactly this language, or else in another region's version of it. */
function findLanguage<Track extends { language: string | null }>(tracks: Track[], wanted: string): Track | undefined {
  const base = (code: string) => code.split('-')[0];
  return (
    tracks.find(({ language }) => language === wanted) ??
    tracks.find(({ language }) => language !== null && !language.endsWith('-desc') && base(language) === base(wanted))
  );
}
