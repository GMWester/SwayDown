// Descriptions of videos in the shape the downloader gives them. Names, codecs and sizes of the
// 4K video are from a real one (aqz-KE-bpKQ, listed on 2026-12-22).

import type { RawFormat, RawInfo, RawSubtitle } from '../../packages/core/src/video-options.ts';

const MB = 1024 * 1024;

const picture = (id: string, note: string, width: number, height: number, vcodec: string, megabytes: number, more: Partial<RawFormat> = {}): RawFormat => ({
  format_id: id,
  format_note: `${note}, ${vcodec.startsWith('vp') ? 'webm' : 'mp4'}_dash`,
  ext: vcodec.startsWith('vp') ? 'webm' : 'mp4',
  vcodec,
  acodec: 'none',
  width,
  height,
  fps: /p60/.test(note) ? 60 : 30,
  dynamic_range: /HDR/.test(note) ? 'HDR10' : 'SDR',
  filesize: Math.round(megabytes * MB),
  tbr: megabytes * 13,
  protocol: 'https',
  url: `https://rr1---sn-x.googlevideo.com/videoplayback?itag=${id}`,
  has_drm: false,
  ...more,
});

const sound = (id: string, note: string, acodec: string, kbps: number, channels: number, megabytes: number, more: Partial<RawFormat> = {}): RawFormat => ({
  format_id: id,
  format_note: note,
  ext: acodec === 'opus' ? 'webm' : 'm4a',
  vcodec: 'none',
  acodec,
  audio_channels: channels,
  abr: kbps,
  tbr: kbps,
  filesize: Math.round(megabytes * MB),
  protocol: 'https',
  url: `https://rr1---sn-x.googlevideo.com/videoplayback?itag=${id}`,
  has_drm: false,
  language: 'en',
  language_preference: -1,
  ...more,
});

const STORYBOARD: RawFormat = {
  format_id: 'sb0', format_note: 'storyboard', ext: 'mhtml', vcodec: 'none', acodec: 'none',
  width: 320, height: 180, protocol: 'mhtml', url: 'https://i.ytimg.com/sb/x',
};

export const captions = (language: string, name: string): RawSubtitle[] =>
  ['json3', 'srv1', 'srv2', 'srv3', 'ttml', 'srt', 'vtt'].map((ext) => ({
    ext, name, url: `https://www.youtube.com/api/timedtext?v=x&lang=${language}&fmt=${ext}`,
  }));

const base = (id: string, title: string): RawInfo => ({
  id,
  title,
  webpage_url: `https://www.youtube.com/watch?v=${id}`,
  channel: 'Blender',
  duration: 635,
  thumbnail: `https://i.ytimg.com/vi/${id}/maxresdefault.jpg`,
  upload_date: '20141110',
  live_status: 'not_live',
  formats: [],
  subtitles: {},
  automatic_captions: {},
  chapters: null,
});

/** 4K, 60 frames a second, one language, stereo and surround. */
export function fourK(): RawInfo {
  return {
    ...base('aqz-KE-bpKQ', 'Big Buck Bunny 60fps 4K - Official Blender Foundation Short Film'),
    formats: [
      STORYBOARD,
      sound('139-drc', 'low, DRC, m4a_dash', 'mp4a.40.5', 49, 2, 3.69),
      sound('249', 'low, webm_dash', 'opus', 50, 2, 3.75),
      sound('256', 'low, m4a_dash', 'mp4a.40.5', 195, 6, 14.76),
      sound('251-drc', 'medium, DRC, webm_dash', 'opus', 129, 2, 9.79),
      sound('140', 'medium, m4a_dash', 'mp4a.40.2', 129, 2, 9.8),
      sound('251', 'medium, webm_dash', 'opus', 129, 2, 9.73),
      sound('380', 'high, m4a_dash', 'ac-3', 384, 6, 29.06),
      sound('328', 'high, m4a_dash', 'ec-3', 384, 6, 29.06),
      sound('258', 'high, m4a_dash', 'mp4a.40.2', 388, 6, 29.34),
      picture('160', '144p', 256, 144, 'avc1.4D400C', 4.33),
      picture('394', '144p', 256, 144, 'av01.0.00M.08', 4.27),
      picture('133', '240p', 426, 240, 'avc1.4D4015', 9.37),
      picture('134', '360p', 640, 360, 'avc1.4D401E', 18.92),
      { ...picture('18', '360p', 640, 360, 'avc1.42001E', 28.68), format_note: '360p', acodec: 'mp4a.40.2', audio_channels: 2, filesize: undefined, filesize_approx: Math.round(28.68 * MB) },
      picture('243', '360p', 640, 360, 'vp9', 24.36),
      picture('396', '360p', 640, 360, 'av01.0.01M.08', 14.67),
      picture('135', '480p', 854, 480, 'avc1.4D401F', 30.69),
      picture('397', '480p', 854, 480, 'av01.0.04M.08', 25.2),
      picture('136', '720p', 1280, 720, 'avc1.4D401F', 90.43),
      picture('298', '720p60', 1280, 720, 'avc1.4D4020', 152.57),
      picture('398', '720p60', 1280, 720, 'av01.0.08M.08', 66.41),
      picture('299', '1080p60', 1920, 1080, 'avc1.64002A', 269.14),
      picture('303', '1080p60', 1920, 1080, 'vp9', 248.84),
      picture('399', '1080p60', 1920, 1080, 'av01.0.09M.08', 129.61),
      picture('308', '1440p60', 2560, 1440, 'vp9', 497.7),
      picture('400', '1440p60', 2560, 1440, 'av01.0.12M.08', 310.96),
      picture('315', '2160p60', 3840, 2160, 'vp9', 1402.9),
      picture('401', '2160p60', 3840, 2160, 'av01.0.13M.08', 669.04),
    ],
  };
}

/** Spoken in Spanish, dubbed, described for blind people, with written and automatic captions. */
export function dubbed(): RawInfo {
  const track = (index: number, language: string, note: string, preference: number) => [
    sound(`140-${index}`, `${note}, medium, m4a_dash`, 'mp4a.40.2', 129, 2, 4, { language, language_preference: preference }),
    sound(`251-${index}`, `${note}, medium, webm_dash`, 'opus', 131, 2, 4.1, { language, language_preference: preference }),
  ];
  return {
    ...base('dubbedVideo', 'Un vídeo doblado'),
    formats: [
      ...track(0, 'en-US', 'English (US)', -1),
      ...track(1, 'es-419', 'Spanish (Latin America) original (default)', 10),
      ...track(2, 'ja', 'Japanese', -1),
      ...track(3, 'es-419-desc', 'Spanish (Latin America) descriptive', -10),
      picture('136', '720p', 1280, 720, 'avc1.4D401F', 40),
      picture('137', '1080p', 1920, 1080, 'avc1.640028', 90),
      picture('335', '1080p60 HDR', 1920, 1080, 'vp9.2', 110),
      picture('399-sr', '1080p, AI-upscaled', 1920, 1080, 'av01.0.08M.08', 60),
      picture('401-sr', '2160p, AI-upscaled', 3840, 2160, 'av01.0.12M.08', 300),
    ],
    subtitles: { en: captions('en', 'English'), 'pt-BR': captions('pt-BR', 'Portuguese (Brazil)'), live_chat: [{ ext: 'json', url: 'https://www.youtube.com/live_chat_replay' }] },
    automatic_captions: {
      'es-orig': captions('es', 'Spanish (Original)'),
      es: captions('es', 'Spanish'),
      en: captions('en', 'English'),
      fr: captions('fr', 'French'),
    },
    chapters: [
      { start_time: 0, end_time: 60, title: 'Inicio' },
      { start_time: 60, end_time: 635, title: 'Fin' },
    ],
  };
}

/** An old video: picture and sound in one piece, and nothing to choose. */
export function onlyCombined(): RawInfo {
  return {
    ...base('jNQXAC9IVRw', 'Me at the zoo'),
    formats: [{ ...picture('18', '240p', 320, 240, 'avc1.42001E', 0.6), acodec: 'mp4a.40.2', audio_channels: 2, language: null }],
  };
}

/** A tall video. YouTube names these by their shorter side. */
export function short(): RawInfo {
  return {
    ...base('shortVideo1', 'A short'),
    formats: [
      sound('140', 'medium, m4a_dash', 'mp4a.40.2', 129, 2, 0.5, { language: null }),
      picture('399', '1080p60', 1080, 1920, 'av01.0.09M.08', 6),
      picture('398', '720p60', 720, 1280, 'av01.0.08M.08', 3),
    ],
  };
}

/** Every version is copy-protected. */
export function copyProtected(): RawInfo {
  return { ...base('movieMovie1', 'A film'), formats: fourK().formats!.map((format) => ({ ...format, has_drm: true })) };
}

export function live(): RawInfo {
  return { ...base('liveStream1', 'Live now'), live_status: 'is_live', formats: [picture('95', '720p', 1280, 720, 'avc1.4D401F', 1, { protocol: 'm3u8_native', acodec: 'mp4a.40.2' })] };
}

export function nothing(): RawInfo {
  return { id: 'emptyVideo1', title: '', webpage_url: 'https://www.youtube.com/watch?v=emptyVideo1' };
}
