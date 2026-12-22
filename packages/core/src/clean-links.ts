// Turning the links YouTube hands out into the plain address of the video or playlist.

import { isYouTubeHost, parseYouTubeUrl } from './youtube-url.ts';

// On these pages we know every parameter that means something, so everything else goes,
// including trackers that do not exist yet.
const KEEP: Record<string, readonly string[]> = {
  '/watch': ['v', 'list', 'index', 't', 'start', 'end', 'lc'],
  '/playlist': ['list', 'jct'],
};

// Other pages may need parameters we do not know about, so only known trackers go.
const TRACKERS =
  /^(si|feature|pp|ab_channel|kw|app|is|source_ve_path|embeds_referring_(euri|origin)|fbclid|gclid|utm_.*)$/;

const ADDRESS_IN_TEXT =
  /https?:\/\/(?:[\w-]+\.)*(?:youtube(?:-nocookie)?\.com|youtu\.be)(?:[/?#][^\s"'<>\\]*)?/gi;

/**
 * The plain form of a YouTube address. An address on another site keeps everything
 * of its own; only a YouTube link inside its parameters is cleaned.
 */
export function cleanLink(link: string): string {
  const url = URL.parse(link);
  if (!url || !/^https?:$/.test(url.protocol)) return link;
  return isYouTubeHost(url.hostname) ? cleanYouTube(url) : cleanNested(url, link);
}

/** Cleans every YouTube address inside a text and leaves the rest exactly as it was. */
export function cleanText(text: string): string {
  return text.replace(ADDRESS_IN_TEXT, (match) => {
    const address = match.replace(/[.,;:!?)\]}]+$/, '');
    const after = match.slice(address.length);
    const inHtml = address.includes('&amp;');
    const plain = cleanLink(inHtml ? address.replaceAll('&amp;', '&') : address);
    return (inHtml ? plain.replaceAll('&', '&amp;') : plain) + after;
  });
}

function cleanYouTube(url: URL): string {
  url.protocol = 'https:';
  const target = parseYouTubeUrl(url.href);
  if (url.hostname === 'youtu.be' && target?.kind === 'video') {
    url.hostname = 'www.youtube.com';
    url.pathname = '/watch';
    url.searchParams.set('v', target.videoId);
  }
  if (url.hostname === 'youtube.com' || url.hostname === 'm.youtube.com') url.hostname = 'www.youtube.com';

  const keep = KEEP[url.pathname];
  const kept = [...url.searchParams].filter(([name]) => (keep ? keep.includes(name) : !TRACKERS.test(name)));
  // The video comes first, so the start of the address is the part people recognise.
  kept.sort(([a], [b]) => Number(b === 'v') - Number(a === 'v'));
  url.search = new URLSearchParams(kept).toString();
  return url.href;
}

function cleanNested(url: URL, original: string): string {
  let changed = false;
  for (const [name, value] of [...url.searchParams]) {
    const cleaned = cleanText(value);
    if (cleaned === value) continue;
    url.searchParams.set(name, cleaned);
    changed = true;
  }
  return changed ? url.href : original;
}
