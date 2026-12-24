// How SwayDown and YouTube look: four themes, one of them made by the person.

import { useEffect, useRef, useState } from 'preact/hooks';
import { toHex, toHsl, type Hsl } from '../../../core/src/hsl.ts';
import { contrast, FIRST_OWN_COLORS, PREVIEWS, type Look, type OwnColors } from '../../../core/src/themes.ts';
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

/** `picker` is whether the system has a way of its own to pick a colour. */
export function LookSettings({ look, picker = true }: { look: Look; picker?: boolean }) {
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
          {WELLS.map(([part, name]) => {
            const change = (color: string) => setColors({ ...colors, [part]: color });
            if (!picker) return <Mixer key={part} name={name} color={colors[part]} change={change} />;
            return (
              <label class="setting" key={part}>
                <b>{name}</b>
                <input type="color" value={colors[part]} onInput={(event) => change(event.currentTarget.value)} />
              </label>
            );
          })}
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

/** A colour that opens into three sliders. */
function Mixer({ name, color, change }: { name: string; color: string; change: (color: string) => void }) {
  const [open, setOpen] = useState(false);
  // Gray has no hue and black no strength, so what was set is kept here.
  const [mixed, setMixed] = useState(() => toHsl(color));
  const now = toHex(mixed) === color ? mixed : toHsl(color);
  const { hue, strength, brightness } = now;
  const slider = (what: keyof Hsl, label: string, most: number, track: string) => (
    <label class="slider">
      <span>{label}</span>
      <input
        type="range"
        max={most}
        value={now[what]}
        style={`--track: linear-gradient(to right, ${track})`}
        onInput={(event) => {
          const next = { ...now, [what]: Number(event.currentTarget.value) };
          setMixed(next);
          change(toHex(next));
        }}
      />
    </label>
  );
  return (
    <div class="mixer">
      <button class="setting" aria-expanded={open} onClick={() => setOpen(!open)}>
        <b>{name}</b>
        <i style={`background: ${color}`} />
      </button>
      {open && (
        <>
          {slider('hue', 'Colour', 360, [0, 60, 120, 180, 240, 300, 360].map((at) => `hsl(${at} 90% 55%)`).join(', '))}
          {slider('strength', 'Strength', 100, `hsl(${hue} 0% ${brightness}%), hsl(${hue} 100% ${brightness}%)`)}
          {slider('brightness', 'Brightness', 100, `#000, hsl(${hue} ${strength}% 50%), #fff`)}
        </>
      )}
    </div>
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
