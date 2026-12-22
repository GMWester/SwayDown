// Reading and building YouTube addresses.

export type YouTubeTarget =
  | { kind: 'video'; videoId: string; playlistId?: string }
  | { kind: 'playlist'; playlistId: string }
  | { kind: 'other' };

export function isYouTubeHost(host: string): boolean {
  return host === 'youtu.be' || /(^|\.)youtube(-nocookie)?\.com$/.test(host);
}

/** What a YouTube address points at, or null when it is not a YouTube address. */
export function parseYouTubeUrl(input: string): YouTubeTarget | null {
  const url = URL.parse(input);
  if (!url || !/^https?:$/.test(url.protocol) || !isYouTubeHost(url.hostname)) return null;

  const videoId = usableId(videoIdIn(url));
  const playlistId = usableId(url.searchParams.get('list'));
  if (videoId) return playlistId ? { kind: 'video', videoId, playlistId } : { kind: 'video', videoId };
  if (url.pathname === '/playlist' && playlistId) return { kind: 'playlist', playlistId };
  return { kind: 'other' };
}

/** A mix goes on for as long as somebody listens, so there is no whole to save. YouTube Music's own albums and lists do end. */
export function isEndless(playlistId: string): boolean {
  return /^(RD(?!CLAK)|UL)/.test(playlistId);
}

export function watchUrl(videoId: string): string {
  return `https://www.youtube.com/watch?v=${videoId}`;
}

export function playlistUrl(playlistId: string): string {
  return `https://www.youtube.com/playlist?list=${playlistId}`;
}

function videoIdIn(url: URL): string | null {
  const [first, second] = url.pathname.split('/').filter(Boolean);
  if (url.hostname === 'youtu.be') return first ?? null;
  if (first === 'watch') return url.searchParams.get('v');
  if (first === 'shorts' || first === 'live' || first === 'embed') return second ?? null;
  return null;
}

function usableId(id: string | null): string | null {
  return id && /^[\w-]+$/.test(id) ? id : null;
}
