// SwayDown's icons, drawn with one pen.

const PATHS = {
  back: 'M15 5l-7 7 7 7',
  forward: 'M9 5l7 7-7 7',
  reload: 'M20 12a8 8 0 1 1-2.5-5.8M20 4v4.5h-4.5',
  close: 'M6 6l12 12M18 6L6 18',
  shield: 'M12 3l7.5 3v5.5c0 4.6-3.1 8-7.5 9.5-4.4-1.5-7.5-4.9-7.5-9.5V6z',
  list: 'M4 6h16M4 12h8M4 18h6M16 12.5v7l5-3.5z',
  sliders: 'M4 7h8M18 7h2M4 17h2M12 17h8M15 7m-3 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0M9 17m-3 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0',
  folder: 'M3 7.5V18a1.5 1.5 0 0 0 1.5 1.5h15A1.5 1.5 0 0 0 21 18V9a1.5 1.5 0 0 0-1.5-1.5H12L10 5H4.5A1.5 1.5 0 0 0 3 6.5z',
  elsewhere: 'M10 5H5v14h14v-5M13 4h7v7M20 4l-9 9',
  stop: 'M7 7h10v10H7z',
  play: 'M8 5.5v13l11-6.5z',
  pause: 'M8.5 5.5v13M15.5 5.5v13',
  next: 'M6 6v12l9-6zM18 6v12',
  previous: 'M18 6v12l-9-6zM6 6v12',
  sound: 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11',
  silent: 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM16 9.5l5 5M21 9.5l-5 5',
  float: 'M20 10V5.5H4v12h6M13 13h8v6h-8z',
  leave: 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5',
  whole: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
} as const;

export function Glyph({ name }: { name: keyof typeof PATHS }) {
  return (
    <svg class="glyph" viewBox="0 0 24 24" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}

/** The arrow from SwayDown's icon. It stands for downloading everywhere. */
export function Mark() {
  return (
    <svg class="glyph mark" viewBox="120 120 784 784" aria-hidden="true">
      <path d="M560 214C410 262 344 356 420 452C486 536 566 560 520 786M338 640L516 806L676 624" />
    </svg>
  );
}
