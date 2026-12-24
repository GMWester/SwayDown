// Themes: which colours they have, and how they take the place of YouTube's own.

export interface OwnColors {
  background: string;
  /** Boxes and menus, and SwayDown's panel. */
  boxes: string;
  text: string;
  /** Buttons and links. */
  accent: string;
}

export interface Look {
  /** "youtube" leaves YouTube's own light or dark as it is. */
  theme: 'youtube' | 'gray' | 'black' | 'custom';
  /** Used by "custom". */
  colors: OwnColors;
}

export interface Palette extends OwnColors {
  dark: boolean;
  /** SwayDown's own buttons. The themes that come with it keep YouTube's blue and SwayDown's mint apart. */
  action: string;
  /** Whether the accent also replaces YouTube's red, as in a video's progress bar. */
  recolorsRed: boolean;
}

const MINT = '#8df7cd';

const BUILT_IN: Record<'gray' | 'black', OwnColors> = {
  gray: { background: '#212121', boxes: '#2e2e2e', text: '#f1f1f1', accent: '#3ea6ff' },
  black: { background: '#000000', boxes: '#121212', text: '#f1f1f1', accent: '#3ea6ff' },
};

/** Own colours begin as the gray theme, so that changing one changes just that one. */
export const FIRST_OWN_COLORS: OwnColors = { ...BUILT_IN.gray, accent: MINT };

/** The four colours that show what a theme looks like in SwayDown itself. */
export const PREVIEWS = { gray: { ...BUILT_IN.gray, accent: MINT }, black: { ...BUILT_IN.black, accent: MINT } };

export function paletteFor({ theme, colors }: Look): Palette | null {
  if (theme === 'youtube') return null;
  if (theme !== 'custom') return { ...BUILT_IN[theme], dark: true, action: MINT, recolorsRed: false };
  return { ...colors, dark: luminance(parse(colors.background)!) < 0.2, action: colors.accent, recolorsRed: true };
}

// ---- YouTube's pages

/** YouTube's names for its colours, with the value each has in the dark theme. */
export type ColorNames = Record<string, string>;

/**
 * Finds the names that differ between YouTube's light and dark themes in its style sheet. YouTube
 * may rename them at any time, but what they stand for shows in their dark value: #0f0f0f is the
 * page, #212121 a box, #f1f1f1 the text.
 */
export function readColorNames(css: string): ColorNames {
  const dark: ColorNames = {};
  const light: ColorNames = {};
  for (const [, selector = '', body = ''] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!body.includes('--')) continue;
    // Whole pages only. A name set for one small part means something else there.
    const parts = selector.split(',').map((part) => part.trim());
    const wide = (theme: string) => parts.some((part) => part.replace(/\[[^\]]*\]|html|:root|\s/g, '') === '' && part.includes(theme));
    const into = wide('[dark]') ? dark : wide('[light]') || parts.includes('html') || parts.includes(':root') ? light : null;
    if (!into) continue;
    for (const [, name = '', value = ''] of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+)/g)) into[name] = value.trim();
  }
  return Object.fromEntries(Object.entries(dark).filter(([name, value]) => changes(value, light[name])));
}

function changes(dark: string, light: string | undefined): boolean {
  const [a, b] = [parse(dark), parse(light ?? '')];
  if (!a || !b) return false;
  if (BLUES[dark]) return dark !== light;
  // White lines over a video differ in strength only; those have nothing to do with the theme.
  return isGray(a) && isGray(b) && Math.abs(a.r - b.r) > 20;
}

/** What each of YouTube's blues is for, by its dark value. */
const BLUES: Record<string, (palette: Palette) => string> = {
  '#3ea6ff': ({ accent }) => accent,
  '#65b8ff': ({ accent, text }) => mix(accent, text, 0.2),
  '#263850': ({ accent, background }) => mix(background, accent, 0.25),
  '#065fd4': ({ accent, background }) => mix(accent, background, 0.35),
  '#def1ff': ({ accent, text }) => mix(text, accent, 0.15),
};

/** The style rules that put a palette onto YouTube's pages. They have to outrank the page's own. */
export function youtubeCss(names: ColorNames, palette: Palette): string {
  const { background, boxes, text, dark, accent, action, recolorsRed } = palette;
  const line = mix(boxes, text, 0.12);
  const lines = Object.entries(names).flatMap(([name, value]) => {
    const color = /^--[\w-]+$/.test(name) ? recolor(value, palette) : null;
    return color ? [`${name}: ${color} !important;`] : [];
  });
  return [
    // A part that YouTube makes dark or light by itself, such as controls over a video, keeps
    // that when it goes against the theme.
    `html, ${dark ? '[dark]' : '[light]'} { ${lines.join(' ')} }`,
    `html { color-scheme: ${dark ? 'dark' : 'light'} !important; --sway-ground: ${fade(boxes, 0.94)}; --sway-text: ${readable(text, boxes, 4.5)}; --sway-action: ${readable(action, boxes, 3)}; --sway-on-action: ${strongest(readable(action, boxes, 3))}; }`,
    `html, body, ytd-app, #home-page-skeleton, #home-container-skeleton, #guide-skeleton, #grid-container-skeleton, #home-chips { background-color: ${background} !important; }`,
    `.skeleton-bg-color { background-color: ${mix(boxes, text, 0.08)} !important; }`,
    // Here YouTube writes its colours straight in, without a name.
    `.ytSearchboxComponentInputBox:not(.ytSearchboxComponentInputBoxUnified) { background-color: ${mix(background, boxes, 0.3)} !important; border-color: ${line} !important; box-shadow: none !important; }`,
    `.ytSearchboxComponentInputBoxHasFocus:not(.ytSearchboxComponentInputBoxUnified) { border-color: ${accent} !important; }`,
    // On its phone page.
    `.sign-in-header { background-color: ${boxes} !important; }`,
    `.ytSearchboxComponentSearchButton { background-color: ${mix(background, text, 0.09)} !important; border-color: ${line} !important; }`,
    `.ytChipBarViewModelLeftArrowContainer::after { background: linear-gradient(to left, transparent, ${background}) !important; }`,
    `.ytChipBarViewModelRightArrowContainer::before { background: linear-gradient(to right, transparent, ${background}) !important; }`,
    ...(recolorsRed
      ? [
          `html { --yt-sys-color-baseline--static-brand-red: ${accent} !important; --yt-spec-static-brand-red: ${accent} !important; }`,
          `.ytp-play-progress, .ytProgressBarLineProgressBarPlayed, .ytFocusedChapterProgressBarLineProgressBarPlayed, .ytThumbnailOverlayProgressBarHostWatchedProgressBarSegment, .ytdThumbnailOverlayResumePlaybackRendererThumbnailOverlayResumePlaybackProgress, ytd-thumbnail-overlay-resume-playback-renderer #progress { background: ${accent} !important; }`,
        ]
      : []),
  ].join('\n');
}

function recolor(value: string, palette: Palette): string | null {
  const blue = BLUES[value.toLowerCase()];
  if (blue) return blue(palette);
  const color = parse(value);
  if (!color || !isGray(color)) return null;
  const gray = onRamp(color.r, palette);
  return color.a === 1 ? gray : fade(gray, color.a);
}

const PAGE = 0x0f;
const BOX = 0x21;
const TEXT = 0xf1;

/** YouTube's dark grays run from the page over the boxes to the text. The theme's own three stand at the same places. */
function onRamp(level: number, { background, boxes, text }: Palette): string {
  if (level <= BOX) return mix(background, boxes, Math.max(0, level - PAGE) / (BOX - PAGE));
  return mix(boxes, text, Math.min(1, (level - BOX) / (TEXT - BOX)));
}

// ---- SwayDown's own bar and panel

/** The bar takes on the page's colours, the panel those of a box. All of it can be read, whatever was picked. */
export function ownColors({ background, boxes, text, action, dark }: Palette): Record<string, string> {
  const raised = mix(boxes, readable(text, boxes, 4.5), 0.1);
  const accent = readable(action, boxes, 3);
  // Text lies on the panel, on its buttons and in its fields, so it has to work on all three.
  const on = [boxes, raised, background];
  const strong = on.reduce((color, ground) => readable(color, ground, 4.5), text);
  const legible = on.every((ground) => contrast(strong, ground) >= 4.5);
  return {
    '--ground': boxes,
    '--well': legible ? background : boxes,
    '--raised': legible ? raised : boxes,
    '--line': mix(boxes, strong, 0.22),
    '--accent': accent,
    '--accent-hover': mix(accent, strong, 0.25),
    '--on-accent': strongest(accent),
    '--text': strong,
    '--quiet': readable(mix(boxes, strong, 0.68), boxes, 4.5),
    '--problem': readable(dark ? '#ffb8a3' : '#a3341b', boxes, 4.5),
    '--page': background,
    '--ink': readable(text, background, 4.5),
    '--page-quiet': readable(mix(background, text, 0.68), background, 4.5),
    '--page-hover': fade(readable(text, background, 4.5), 0.1),
    '--own': readable(action, background, 3),
  };
}

// ---- colours

interface Color {
  r: number;
  g: number;
  b: number;
  a: number;
}

function parse(value: string): Color | null {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value)?.[1];
  if (hex) {
    const [r, g, b] = hex.length === 3 ? [...hex].map((digit) => digit + digit) : hex.match(/../g)!;
    return { r: Number.parseInt(r!, 16), g: Number.parseInt(g!, 16), b: Number.parseInt(b!, 16), a: 1 };
  }
  const numbers = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+))?\s*\)$/i.exec(value);
  if (!numbers) return null;
  const [r, g, b, a] = numbers.slice(1).map((number) => (number === undefined ? 1 : Number(number)));
  return { r: r!, g: g!, b: b!, a: a! };
}

/** Some of YouTube's grays are a hair blue. */
function isGray({ r, g, b }: Color): boolean {
  return Math.max(r, g, b) - Math.min(r, g, b) <= 6;
}

function write(...parts: number[]): string {
  return `#${parts.map((part) => Math.round(part).toString(16).padStart(2, '0')).join('')}`;
}

/** From one colour towards another: 0 is the first, 1 the second. */
function mix(from: string, to: string, share: number): string {
  const [a, b] = [parse(from)!, parse(to)!];
  return write(a.r + (b.r - a.r) * share, a.g + (b.g - a.g) * share, a.b + (b.b - a.b) * share);
}

function fade(color: string, alpha: number): string {
  const { r, g, b } = parse(color)!;
  return `rgb(${r} ${g} ${b} / ${alpha})`;
}

function luminance({ r, g, b }: Color): number {
  const [red, green, blue] = [r, g, b].map((part) => {
    const share = part / 255;
    return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!;
}

/** How well one colour stands out from another, from 1 to 21. Text needs 4.5. */
export function contrast(a: string, b: string): number {
  const [low, high] = [luminance(parse(a)!), luminance(parse(b)!)].sort((x, y) => x - y);
  return (high! + 0.05) / (low! + 0.05);
}

function strongest(on: string): string {
  return contrast('#000000', on) >= contrast('#ffffff', on) ? '#000000' : '#ffffff';
}

/** The colour itself when it stands out enough, or else the nearest shade of it that does. */
function readable(color: string, on: string, least: number): string {
  const towards = strongest(on);
  for (let share = 0; share < 1; share += 0.05) {
    const shade = mix(color, towards, share);
    if (contrast(shade, on) >= least) return shade;
  }
  return towards;
}
