// Lets somebody point at a thing on the page and make it go away for good.

import { selectorFor } from './selector.ts';

export interface PickerHooks {
  /** Puts a rule into the page at once, and returns what takes it out again. */
  insert(css: string): () => void;
  /** Keeps the rule for every later visit. */
  keep(rule: string): void;
  forget(rule: string): void;
}

/** Everything a page might react to when it is pressed. */
const PRESSES = ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'auxclick', 'dblclick', 'contextmenu', 'touchstart', 'touchend'];
const HOVERS = ['pointerover', 'pointerenter', 'mouseover', 'mouseenter', 'mousemove'];
const MOST_FRAMES = 80;
/** After hiding something the bar stays this long, for second thoughts. */
const SECOND_THOUGHTS = 10_000;

const CSS = `
  :host { position: fixed; inset: 0; z-index: 2147483647; pointer-events: none; }
  i { position: fixed; border-radius: 4px; background: color-mix(in srgb, var(--sway-action, #8df7cd) 24%, transparent); outline: 2px solid var(--sway-action, #8df7cd); }
  div {
    position: fixed; left: 50%; bottom: 28px; translate: -50% 0; display: flex; align-items: center; gap: 6px; padding: 8px 8px 8px 18px;
    border-radius: 14px; pointer-events: auto; font: 500 14px/1.3 system-ui, 'Segoe UI', sans-serif; white-space: nowrap;
    color: var(--sway-text, #ecfff7); background: var(--sway-ground, #0d3b36); box-shadow: 0 8px 28px rgb(0 0 0 / 38%);
  }
  div.high { bottom: auto; top: 76px; }
  span { margin-right: 12px; }
  button { height: 34px; padding: 0 14px; border: 0; border-radius: 9px; font: inherit; color: inherit; background: color-mix(in srgb, currentColor 14%, transparent); }
  button:hover:enabled { background: color-mix(in srgb, currentColor 26%, transparent); }
  button:disabled { opacity: 0.4; }
  button.main { font-weight: 650; color: var(--sway-on-action, #082f2b); background: var(--sway-action, #8df7cd); }
  button:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
  /* On a phone the words have a line of their own, and all of it stands above YouTube's bar at the bottom. */
  @media (max-width: 600px) {
    div { right: 12px; bottom: 72px; left: 12px; translate: none; flex-wrap: wrap; padding: 12px; }
    span { flex: 1 0 100%; margin: 0 4px 4px; }
    button { flex: 1; height: 44px; padding: 0 8px; }
  }
`;

let stopCurrent: (() => void) | null = null;

/** Starts pointing, or goes straight to what is at a place on the page. */
export function pickToHide(hooks: PickerHooks, at: { x: number; y: number } | null): void {
  stopCurrent?.();
  const host = document.createElement('sway-picker');
  const root = host.attachShadow({ mode: 'open' });
  const style = new CSSStyleSheet();
  style.replaceSync(CSS);
  root.adoptedStyleSheets = [style];
  const bar = document.createElement('div');
  root.append(bar);
  document.body.append(host);

  /** From the first thing pointed at to the widest one tried so far. */
  let path: Element[] = [];
  let chosen = false;
  let aimed: Element | null = null;
  const current = () => path.at(-1) ?? null;

  // ---- what is shown

  const say = (text: string, buttons: { name: string; act: () => void; main?: boolean; off?: boolean }[]) => {
    const words = document.createElement('span');
    words.textContent = text;
    bar.replaceChildren(
      words,
      ...buttons.map(({ name, act, main, off }) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = name;
        button.disabled = off ?? false;
        if (main) button.className = 'main';
        button.addEventListener('click', act);
        return button;
      }),
    );
  };
  const frame = (elements: Iterable<Element>) => {
    for (const old of root.querySelectorAll('i')) old.remove();
    for (const element of [...elements].slice(0, MOST_FRAMES)) {
      const { left, top, width, height } = element.getBoundingClientRect();
      if (!width || !height) continue;
      const box = document.createElement('i');
      Object.assign(box.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
      root.prepend(box);
    }
  };
  const draw = () => {
    const element = current();
    if (!chosen || !element) return frame(aimed ? [aimed] : []);
    const all = document.querySelectorAll(selectorFor(element));
    frame(all);
    const middle = element.getBoundingClientRect();
    bar.classList.toggle('high', middle.top + middle.height / 2 > innerHeight * 0.7);
    say(all.length === 1 ? '1 thing on this page' : `${all.length} things on this page`, [
      { name: 'Hide', act: hide, main: true },
      { name: 'Wider', act: wider, off: !larger(element) },
      { name: 'Narrower', act: narrower, off: path.length < 2 },
      { name: 'Cancel', act: stop },
    ]);
  };

  // ---- choosing

  const choose = (element: Element) => {
    path = [outermost(element)];
    chosen = true;
    draw();
  };
  const wider = () => {
    const next = current() && larger(current()!);
    if (next) path.push(next);
    draw();
  };
  const narrower = () => {
    if (path.length > 1) path.pop();
    draw();
  };
  const hide = () => {
    const selector = selectorFor(current()!);
    const rule = `${location.hostname}##${selector}`;
    const show = hooks.insert(`${selector} { display: none !important; }`);
    hooks.keep(rule);
    release();
    frame([]);
    say('Hidden', [
      {
        name: 'Undo',
        act() {
          show();
          hooks.forget(rule);
          stop();
        },
      },
      { name: 'Done', act: stop, main: true },
    ]);
    leaving = window.setTimeout(stop, SECOND_THOUGHTS);
  };

  // ---- keeping the page out of it

  const ours = (event: Event) => event.composedPath().includes(host);
  const press = (event: Event) => {
    if (ours(event)) return;
    // A finger may still scroll to what it is looking for. Without that there would be no click, either.
    if (!event.type.startsWith('touch')) event.preventDefault();
    event.stopImmediatePropagation();
    if (event.type === 'click' && event.isTrusted) choose(under(event as MouseEvent) ?? document.body);
  };
  const hover = (event: Event) => {
    if (!ours(event)) event.stopImmediatePropagation();
  };
  const move = (event: PointerEvent) => {
    if (chosen || ours(event)) return;
    const element = under(event);
    if (element === aimed) return;
    aimed = element && outermost(element);
    draw();
  };
  const key = (event: KeyboardEvent) => {
    const act = { Escape: stop, ...(chosen ? { Enter: hide, ArrowUp: wider, ArrowDown: narrower } : {}) }[event.key];
    // A button somebody moved to keeps its Enter key.
    if (!act || (event.key === 'Enter' && ours(event))) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    act();
  };
  const under = ({ clientX: x, clientY: y }: { clientX: number; clientY: number }) =>
    document.elementsFromPoint(x, y).find((element) => element !== host && element !== document.documentElement) ?? null;

  let leaving = 0;
  const listen = (change: 'addEventListener' | 'removeEventListener') => {
    for (const type of PRESSES) window[change](type, press, true);
    for (const type of HOVERS) window[change](type, hover, true);
    window[change]('pointermove', move as EventListener, true);
    window[change]('scroll', draw, true);
    window[change]('resize', draw);
  };
  const release = () => listen('removeEventListener');
  function stop() {
    clearTimeout(leaving);
    release();
    removeEventListener('keydown', key, true);
    host.remove();
    if (stopCurrent === stop) stopCurrent = null;
  }

  stopCurrent = stop;
  listen('addEventListener');
  addEventListener('keydown', key, true);
  say(`${matchMedia('(pointer: coarse)').matches ? 'Tap' : 'Click'} what you want to hide`, [{ name: 'Cancel', act: stop }]);
  const first = at && under({ clientX: at.x, clientY: at.y });
  if (first) choose(first);
}

const size = (element: Element) => element.getBoundingClientRect();

/** Wrappers of the same size look like one thing, and the outer one leaves no gap behind. */
function outermost(element: Element): Element {
  let best = element;
  for (let next = element.parentElement; next && next !== document.body; next = next.parentElement) {
    const [a, b] = [size(best), size(next)];
    if (Math.abs(a.width - b.width) > 2 || Math.abs(a.height - b.height) > 2) break;
    best = next;
  }
  return best;
}

/** The next thing around it that is visibly bigger, short of the whole page. */
function larger(element: Element): Element | null {
  const next = element.parentElement;
  return next && next !== document.body && next !== document.documentElement ? outermost(next) : null;
}
