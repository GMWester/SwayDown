// How SwayDown and YouTube look: four themes, one of them made by the person.

import { useEffect, useRef, useState } from 'preact/hooks';
import { contrast, FIRST_OWN_COLORS, PREVIEWS, type Look, type OwnColors } from '../../../../../packages/core/src/themes.ts';
import { sway, usePicked } from '../sway.ts';

/** Below this, small print gets hard to read. */
const READABLE = 4.5;
/** How often a colour that is being dragged is shown for real, in milliseconds. */
const PACE = 60;

const WELLS: [keyof OwnColors, string][] = [
  ['background', 'Background'],
  ['boxes', 'Boxes and menus'],
  ['text', 'Text'],
  ['accent', 'Buttons and links'],
];

export function LookSettings({ look }: { look: Look }) {
  const [colors, setColors] = useSmoothly(look.colors);
  const [theme, setTheme] = usePicked(look.theme, (next) => sway.changeSettings({ look: { theme: next } }));
  const looks: [Look['theme'], string, OwnColors | null][] = [
    ['youtube', 'Same as YouTube', null],
    ['gray', 'Dark gray', PREVIEWS.gray],
    ['black', 'Black', PREVIEWS.black],
    ['custom', 'Your own colours', colors],
  ];
  const unclear = [colors.background, colors.boxes].some((on) => contrast(colors.text, on) < READABLE);
  return (
    <>
      <h2 id="look">Look</h2>
      <div class="looks" role="radiogroup" aria-labelledby="look">
        {looks.map(([one, name, shown]) => (
          <label class="look" key={one}>
            <input type="radio" name="look" checked={theme === one} onChange={() => setTheme(one)} />
            <span class="preview" style={shown ? previewOf(shown) : HALVES} aria-hidden="true">
              <i />
              <i />
              <i />
              <i />
            </span>
            <span class="what">{name}</span>
          </label>
        ))}
      </div>
      {theme === 'custom' && (
        <div style="margin-top: 14px">
          {WELLS.map(([part, name]) => (
            <label class="setting" key={part}>
              <b>{name}</b>
              <input type="color" value={colors[part]} onInput={(event) => setColors({ ...colors, [part]: event.currentTarget.value })} />
            </label>
          ))}
          {unclear && <p class="careful">This text will be hard to read on these colours.</p>}
          <div class="setting">
            <small />
            <button class="plain" onClick={() => setColors({ ...FIRST_OWN_COLORS })}>
              Start over
            </button>
          </div>
        </div>
      )}
    </>
  );
}

function previewOf({ background, boxes, text, accent }: OwnColors): string {
  return `--a:${background};--b:${boxes};--c:${text};--d:${accent}`;
}

/** YouTube itself can be either, with SwayDown's green beside it. */
const HALVES = '--a:linear-gradient(115deg,#fff 34%,#0f0f0f 34.5%);--b:#0d3b36;--c:#888;--d:#8df7cd';

/** Colours change many times a second while somebody drags. They show here at once and are sent at a steady pace. */
function useSmoothly(saved: OwnColors): [OwnColors, (colors: OwnColors) => void] {
  const [shown, setShown] = useState(saved);
  const waiting = useRef<{ timer: number; next: OwnColors | null }>({ timer: 0, next: null });
  const known = JSON.stringify(saved);
  useEffect(() => {
    if (!waiting.current.timer) setShown(saved);
  }, [known]);

  const send = () => {
    const { next } = waiting.current;
    waiting.current.next = null;
    waiting.current.timer = next ? window.setTimeout(send, PACE) : 0;
    if (next) void sway.changeSettings({ look: { theme: 'custom', colors: next } });
  };
  return [
    shown,
    (colors) => {
      setShown(colors);
      waiting.current.next = colors;
      if (!waiting.current.timer) send();
    },
  ];
}
