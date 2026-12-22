// File names from video titles, valid on Windows, macOS, Linux and USB sticks alike.

/** Most file systems stop at 255 bytes, and the ending and a number have to fit too. */
const MOST_BYTES = 200;

export function safeFileName(title: string, id: string): string {
  const name = title
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    // Control characters, and invisible ones that can make a name read backwards. The joiners
    // that hold emoji and some scripts together stay.
    .replace(/[\p{Cc}\u200B\u200E\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/gu, '')
    .replace(/ ?: /g, ' - ')
    .replace(/:$/, '')
    .replace(/[/\\|:]/g, '-')
    .replace(/"/g, "'")
    .replace(/[<>?*]/g, '')
    .replace(/^[\s.]+/, '');
  const short = shorten(name).replace(/[\s.]+$/, '');
  if (/^[-\s.']*$/.test(short)) return id;
  // Windows still reserves the names of devices from the 1980s, whatever comes after the dot.
  return short.replace(/^(con|prn|aux|nul|com\d|lpt\d)(?=\.|$)/i, '$1_');
}

/** `Title.mkv`, or `Title (2).mkv` and so on when that is taken. */
export function distinctName(name: string, ending: string, exists: (file: string) => boolean): string {
  for (let number = 1; ; number += 1) {
    const file = number === 1 ? `${name}${ending}` : `${name} (${number})${ending}`;
    if (!exists(file)) return file;
  }
}

function shorten(text: string): string {
  const bytes = new TextEncoder();
  let length = 0;
  let kept = '';
  // By what a person sees as one character: an emoji family is seven code points long.
  for (const { segment } of new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(text)) {
    length += bytes.encode(segment).length;
    if (length > MOST_BYTES) break;
    kept += segment;
  }
  return kept;
}
