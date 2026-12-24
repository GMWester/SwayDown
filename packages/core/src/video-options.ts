// What a video can be saved as: the qualities, languages and subtitles it really has, taken
// from the downloader's description of it.

export interface RawSubtitle {
  ext: string;
  url: string;
  name?: string;
}

export interface RawFormat {
  format_id: string;
  format_note?: string;
  ext?: string;
  vcodec?: string;
  acodec?: string;
  width?: number | null;
  height?: number | null;
  fps?: number | null;
  dynamic_range?: string | null;
  audio_channels?: number | null;
  abr?: number | null;
  tbr?: number | null;
  filesize?: number | null | undefined;
  filesize_approx?: number | null;
  language?: string | null;
  /** 10 for the language the video was made in. */
  language_preference?: number | null;
  protocol?: string;
  url?: string;
  has_drm?: boolean | 'maybe';
}

/** The parts of the downloader's description that SwayDown uses. */
export interface RawInfo {
  id: string;
  title?: string;
  webpage_url?: string;
  channel?: string | null;
  uploader?: string | null;
  duration?: number | null;
  thumbnail?: string | null;
  upload_date?: string | null;
  live_status?: string | null;
  formats?: RawFormat[];
  subtitles?: Record<string, RawSubtitle[]> | null;
  automatic_captions?: Record<string, RawSubtitle[]> | null;
  chapters?: { start_time: number; end_time: number; title?: string }[] | null;
}

export interface VideoQuality {
  formatId: string;
  /** As YouTube names it, such as "1080p60 HDR". */
  label: string;
  lines: number;
  fps: number;
  hdr: boolean;
  /** Enlarged by a computer rather than filmed at this size. */
  upscaled: boolean;
  codec: 'AV1' | 'VP9' | 'H.264' | 'Other';
  bytes: number | null;
  /** Picture and sound in one piece, as very old videos have it. */
  hasAudio: boolean;
}

export interface AudioQuality {
  formatId: string;
  label: string;
  kind: 'normal' | 'surround' | 'stable';
  kbps: number;
  codec: 'Opus' | 'AAC' | 'Dolby' | 'Other';
  bytes: number | null;
}

export interface AudioTrack {
  language: string | null;
  label: string;
  /** The language the video was made in. */
  original: boolean;
  /** Best first. */
  qualities: AudioQuality[];
}

export interface SubtitleTrack {
  key: string;
  label: string;
  language: string;
  automatic: boolean;
  translated: boolean;
}

export interface VideoOptions {
  id: string;
  title: string;
  channel: string | null;
  seconds: number | null;
  picture: string | null;
  url: string;
  live: boolean;
  copyProtected: boolean;
  qualities: VideoQuality[];
  audio: AudioTrack[];
  subtitles: SubtitleTrack[];
  chapters: { start: number; end: number; title: string }[];
}

/** What to save. Nothing chosen for `video` means sound only. */
export interface Choice {
  video: string | null;
  audio: string[];
  subtitles: string[];
}

/** What comes first: the smallest, the smallest where nothing is built in for AV1, or what plays everywhere. */
export type Prefer = 'smallest' | 'smallest-without-av1' | 'compatible';

export function readOptions(info: RawInfo, prefer: Prefer): VideoOptions {
  const real = (info.formats ?? []).filter((format) => format.ext !== 'mhtml' && (has(format.vcodec) || has(format.acodec)));
  const usable = real.filter((format) => format.has_drm !== true && format.url && !/DAMAGED/.test(format.format_note ?? ''));
  const audio = readAudio(usable.filter((format) => !has(format.vcodec)), prefer);
  return {
    id: info.id,
    title: info.title || info.id,
    channel: info.channel ?? info.uploader ?? null,
    seconds: info.duration ?? null,
    picture: info.thumbnail ?? null,
    url: info.webpage_url ?? `https://www.youtube.com/watch?v=${info.id}`,
    live: info.live_status === 'is_live' || info.live_status === 'is_upcoming',
    copyProtected: real.length > 0 && real.every((format) => format.has_drm === true),
    qualities: readQualities(usable.filter((format) => has(format.vcodec)), prefer, audio.length > 0),
    audio,
    subtitles: readSubtitles(info),
    chapters: (info.chapters ?? []).map(({ start_time, end_time, title }) => ({ start: start_time, end: end_time, title: title ?? '' })),
  };
}

/** The same description with only the chosen parts left, for the downloader to fetch. Subtitles are named s0, s1 and so on. */
export function selectedInfo(info: RawInfo, choice: Choice): RawInfo {
  const wanted = [choice.video, ...choice.audio];
  const subtitles = choice.subtitles.map((key) => subtitleSource(info, key)).filter((source) => source !== null);
  return {
    ...info,
    formats: (info.formats ?? []).filter(({ format_id }) => wanted.includes(format_id)),
    subtitles: Object.fromEntries(subtitles.map((source, index) => [`s${index}`, [source]])),
    automatic_captions: {},
  };
}

// ---- pictures

const PICTURE_ORDER: Record<Prefer, readonly VideoQuality['codec'][]> = {
  smallest: ['AV1', 'VP9', 'H.264', 'Other'],
  'smallest-without-av1': ['VP9', 'H.264', 'AV1', 'Other'],
  compatible: ['H.264', 'VP9', 'AV1', 'Other'],
};

function readQualities(formats: RawFormat[], prefer: Prefer, separateSound: boolean): VideoQuality[] {
  const order = PICTURE_ORDER[prefer];
  const rank = (quality: VideoQuality, format: RawFormat) =>
    // With separate sound, a piece that already holds sound would only waste space.
    Number(separateSound && quality.hasAudio) * 100 + Number(format.protocol !== 'https') * 10 + order.indexOf(quality.codec);

  const best = new Map<string, { quality: VideoQuality; rank: number }>();
  for (const format of formats) {
    const quality = readQuality(format);
    const known = best.get(quality.label);
    if (!known || rank(quality, format) < known.rank) best.set(quality.label, { quality, rank: rank(quality, format) });
  }
  const all = [...best.values()].map(({ quality }) => quality);
  return all
    .filter(({ upscaled, lines }) => !upscaled || !all.some((other) => !other.upscaled && other.lines === lines))
    .sort((a, b) => b.lines - a.lines || b.fps - a.fps || Number(b.hdr) - Number(a.hdr));
}

function readQuality(format: RawFormat): VideoQuality {
  const note = format.format_note ?? '';
  const named = /(\d{3,4})p(\d{2,3})?/.exec(note);
  const width = format.width ?? 0;
  const height = format.height ?? 0;
  // YouTube names a tall video by its shorter side.
  const lines = named ? Number(named[1]) : width && height ? Math.min(width, height) : height;
  const fps = named?.[2] ? Number(named[2]) : Math.round(format.fps ?? 30);
  const hdr = /HDR/.test(note) || Boolean(format.dynamic_range && format.dynamic_range !== 'SDR');
  const upscaled = /AI-upscaled/i.test(note);
  return {
    formatId: format.format_id,
    label: `${lines}p${fps > 30 ? fps : ''}${hdr ? ' HDR' : ''}${upscaled ? ' AI-upscaled' : ''}`,
    lines,
    fps,
    hdr,
    upscaled,
    codec: pictureCodec(format.vcodec ?? ''),
    bytes: size(format),
    hasAudio: has(format.acodec),
  };
}

function pictureCodec(name: string): VideoQuality['codec'] {
  if (/^av01/.test(name)) return 'AV1';
  if (/^vp0?9/.test(name)) return 'VP9';
  if (/^avc/.test(name)) return 'H.264';
  return 'Other';
}

// ---- sound

const DESCRIBED = /-desc$/;
const KINDS: readonly AudioQuality['kind'][] = ['normal', 'surround', 'stable'];

function readAudio(formats: RawFormat[], prefer: Prefer): AudioTrack[] {
  const tracks = Map.groupBy(formats, ({ language }) => language ?? null);
  const preference = (list: RawFormat[]) => Math.max(...list.map(({ language_preference }) => language_preference ?? -1));
  const highest = Math.max(...[...tracks.values()].map(preference));
  return [...tracks]
    .map(([language, list]) => {
      const original = preference(list) === highest;
      const name = trackName(language);
      return {
        language,
        label: original && tracks.size > 1 ? `${name} (original)` : name,
        original,
        qualities: readAudioQualities(list, prefer),
      };
    })
    .sort(
      (a, b) =>
        Number(b.original) - Number(a.original) ||
        Number(DESCRIBED.test(a.language ?? '')) - Number(DESCRIBED.test(b.language ?? '')) ||
        a.label.localeCompare(b.label),
    );
}

function trackName(language: string | null): string {
  if (!language) return 'Original sound';
  return DESCRIBED.test(language) ? `${languageName(language.replace(DESCRIBED, ''))}, described` : languageName(language);
}

function readAudioQualities(formats: RawFormat[], prefer: Prefer): AudioQuality[] {
  const codecs = prefer === 'compatible' ? ['AAC', 'Opus', 'Dolby', 'Other'] : ['Opus', 'AAC', 'Dolby', 'Other'];
  const all = formats.map((format): AudioQuality => {
    const codec = soundCodec(format.acodec ?? '');
    const kind = /\bDRC\b/.test(format.format_note ?? '') ? 'stable' : (format.audio_channels ?? 2) > 2 ? 'surround' : 'normal';
    const kbps = Math.round(format.abr ?? format.tbr ?? 0);
    const prefix = kind === 'stable' ? 'Stable volume, ' : kind === 'surround' ? 'Surround, ' : '';
    return { formatId: format.format_id, label: `${prefix}${kbps} kbps ${codec}`, kind, kbps, codec, bytes: size(format) };
  });
  // Dolby comes last: neither SwayDown's own player nor most browsers can play it.
  const playable = ({ codec }: AudioQuality) => Number(codec === 'Dolby' || codec === 'Other');
  all.sort(
    (a, b) =>
      KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) ||
      playable(a) - playable(b) ||
      (prefer === 'compatible' ? codecs.indexOf(a.codec) - codecs.indexOf(b.codec) : 0) ||
      b.kbps - a.kbps ||
      codecs.indexOf(a.codec) - codecs.indexOf(b.codec),
  );
  return all.filter(({ label }, index) => all.findIndex((other) => other.label === label) === index);
}

function soundCodec(name: string): AudioQuality['codec'] {
  if (/^opus/.test(name)) return 'Opus';
  if (/^mp4a/.test(name)) return 'AAC';
  if (/^[ae]c-?3/.test(name)) return 'Dolby';
  return 'Other';
}

// ---- subtitles

const ORIGINAL = /-orig$/;

function readSubtitles(info: RawInfo): SubtitleTrack[] {
  const written = Object.entries(info.subtitles ?? {})
    .filter(([code]) => code !== 'live_chat')
    .map(([code, sources]): SubtitleTrack => ({
      key: `written:${code}`,
      label: sources[0]?.name || languageName(code),
      language: plainLanguage(code),
      automatic: false,
      translated: false,
    }));

  const codes = Object.keys(info.automatic_captions ?? {});
  // YouTube marks the language that was spoken. When it marks none, nothing was translated either.
  const marked = codes.some((code) => ORIGINAL.test(code));
  const spoken = codes.filter((code) => ORIGINAL.test(code)).map((code) => code.replace(ORIGINAL, ''));
  const automatic = codes
    .filter((code) => ORIGINAL.test(code) || !spoken.includes(code))
    .map((code): SubtitleTrack => {
      const translated = marked && !ORIGINAL.test(code);
      const language = code.replace(ORIGINAL, '');
      return {
        key: `automatic:${code}`,
        label: `${languageName(language)} (${translated ? 'automatic translation' : 'automatic'})`,
        language: plainLanguage(language),
        automatic: true,
        translated,
      };
    });

  const byName = (a: SubtitleTrack, b: SubtitleTrack) =>
    Number(a.translated) - Number(b.translated) || a.label.localeCompare(b.label);
  return [...written.sort(byName), ...automatic.sort(byName)];
}

function subtitleSource(info: RawInfo, key: string): RawSubtitle | null {
  const [kind, code = ''] = key.split(/:(.*)/s);
  const sources = (kind === 'written' ? info.subtitles : info.automatic_captions)?.[code] ?? [];
  return sources.find(({ ext }) => ext === 'srt') ?? sources.find(({ ext }) => ext === 'vtt') ?? sources[0] ?? null;
}

// ---- shared

const names = new Intl.DisplayNames(['en'], { type: 'language', languageDisplay: 'standard' });

/** Languages YouTube translates into whose names the engine was built without. */
const RARE: Record<string, string> = {
  aa: 'Afar', ab: 'Abkhazian', ba: 'Bashkir', bo: 'Tibetan', crs: 'Seychellois Creole', dz: 'Dzongkha', fj: 'Fijian', gaa: 'Ga', gv: 'Manx',
  iu: 'Inuktitut', kha: 'Khasi', kl: 'Greenlandic', lua: 'Luba-Lulua', luo: 'Luo', mfe: 'Mauritian Creole', new: 'Newari', os: 'Ossetian',
  pam: 'Kapampangan', rn: 'Kirundi', sg: 'Sango', ss: 'Swati', tum: 'Tumbuka', ve: 'Venda', war: 'Waray',
};

export function languageName(code: string): string {
  if (Object.hasOwn(RARE, code)) return RARE[code]!;
  try {
    return names.of(code) ?? code;
  } catch {
    return code;
  }
}

/** A language with at most a script and a region. YouTube adds other things to tell its tracks apart. */
function plainLanguage(code: string): string {
  return /^[a-z]{2,3}(-[A-Z][a-z]{3})?(-([A-Z]{2}|\d{3}))?/.exec(code)?.[0] ?? code;
}

function has(codec: string | undefined): boolean {
  return Boolean(codec && codec !== 'none');
}

function size({ filesize, filesize_approx }: RawFormat): number | null {
  return filesize ?? filesize_approx ?? null;
}
