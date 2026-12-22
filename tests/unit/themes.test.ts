import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contrast, ownColors, paletteFor, readColorNames, youtubeCss, type Look } from '../../packages/core/src/themes.ts';
import { defaultSettings, repairSettings } from '../../packages/core/src/settings.ts';
import known from '../../packages/core/src/youtube-colors.json' with { type: 'json' };

/** The way YouTube wrote its colours on 2026-12-22, with made-up names. */
const SHEET = `
  :root{--page:initial}
  [light],html{--page:#fff;--box:#fff;--menu:#fff;--text:#0f0f0f;--soft:#606060;--off:#909090;--line:rgba(0,0,0,0.1);--glass:rgba(255,255,255,0.9);--link:#065fd4;--red:#e1002d;--on-video:#fff;--on-video-line:rgba(255,255,255,0.6);--size:24px;--follows:var(--text)}
  [dark],html[dark]{--page:#0f0f0f;--box:#212121;--menu:#282828;--text:#f1f1f1;--soft:#aaa;--off:#717171;--line:rgba(255,255,255,0.2);--glass:rgba(15,15,15,0.8);--link:#3ea6ff;--red:#e1002d;--on-video:#fff;--on-video-line:rgba(255,255,255,0.3);--size:24px;--follows:var(--text)}
  .thing{color:var(--text)} html[dark] .thing{background:var(--box)}
  @media (min-width:792px){html[dark] .other{--inner:#212121}}
`;
const NAMES = readColorNames(SHEET);
const look = (theme: Look['theme'], colors: Partial<Look['colors']> = {}): Look => ({ theme, colors: { ...defaultSettings().look.colors, ...colors } });

/** What a theme turns one of YouTube's names into. */
function value(css: string, name: string): string {
  return new RegExp(`${name}: ([^;]+?) !important`).exec(css)?.[1] ?? 'left alone';
}
const rgb = (hex: string) => [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));

test('a gray that is a hair blue still counts as gray', () => {
  const css = '[light]{--fill:rgba(0,0,0,0.05)} [dark]{--fill:rgba(225,225,229,0.1)}';
  assert.deepEqual(readColorNames(css), { '--fill': 'rgba(225,225,229,0.1)' });
});

test('learns which of YouTube\'s names change between light and dark, and leaves the rest', () => {
  assert.deepEqual(NAMES, {
    '--page': '#0f0f0f', '--box': '#212121', '--menu': '#282828', '--text': '#f1f1f1', '--soft': '#aaa', '--off': '#717171',
    '--line': 'rgba(255,255,255,0.2)', '--glass': 'rgba(15,15,15,0.8)', '--link': '#3ea6ff',
  });
  assert.deepEqual(readColorNames('body{color:red}'), {});
});

test('knows today\'s real names, so a page is right from its first moment', () => {
  const names = known['www.youtube.com'] as Record<string, string>;
  // The ones that paint most of the page, whatever they are called tomorrow.
  assert.equal(names['--t3e41d7b17b187f69'], '#0f0f0f');
  assert.equal(names['--yt-sys-color-baseline--base-background'], '#0f0f0f');
  assert.equal(names['--tffc2fd3a644f6275'], '#f1f1f1');
  assert.ok(Object.keys(names).length > 60);
  const css = youtubeCss(names, paletteFor(look('black'))!);
  assert.equal(value(css, '--t3e41d7b17b187f69'), '#000000');
});

test('same as YouTube means hands off', () => assert.equal(paletteFor(look('youtube')), null));

test('dark gray is neutral all the way through', () => {
  const css = youtubeCss(NAMES, paletteFor(look('gray'))!);
  for (const name of ['--page', '--box', '--menu', '--text', '--soft', '--off']) {
    const [r, g, b] = rgb(value(css, name));
    assert.ok(r === g && g === b, `${name} is ${value(css, name)}`);
  }
  const [page, box, menu, text] = ['--page', '--box', '--menu', '--text'].map((name) => rgb(value(css, name))[0]!);
  assert.ok(page! > 24 && page! < 48, 'clearly gray, clearly dark');
  assert.ok(page! < box! && box! < menu! && menu! < text!, 'each layer a little lighter than the one below');
});

test('black is really black, for screens that switch those pixels off', () => {
  const palette = paletteFor(look('black'))!;
  const css = youtubeCss(NAMES, palette);
  assert.equal(value(css, '--page'), '#000000');
  assert.equal(value(css, '--glass'), 'rgb(0 0 0 / 0.8)');
  assert.ok(rgb(value(css, '--box'))[0]! < 24 && rgb(value(css, '--box'))[0]! > 0, 'boxes can still be told apart');
  assert.match(css, /html, body[^{]*\{ background-color: #000000 !important/);
});

test('the search box, whose colours YouTube writes straight in, joins the theme too', () => {
  const css = youtubeCss(NAMES, paletteFor(look('custom', { background: '#102030', boxes: '#203040' }))!);
  const box = /ytSearchboxComponentInputBox:not[^{]*\{ background-color: (#\w+)/.exec(css)?.[1];
  assert.ok(box && rgb(box).every((part, i) => part >= rgb('#102030')[i]! && part <= rgb('#203040')[i]!), box);
});

test('own colours go where they belong, and everything between is mixed from them', () => {
  const css = youtubeCss(NAMES, paletteFor(look('custom', { background: '#102030', boxes: '#203040', text: '#ffeedd', accent: '#ff8800' }))!);
  assert.equal(value(css, '--page'), '#102030');
  assert.equal(value(css, '--box'), '#203040');
  assert.equal(value(css, '--text'), '#ffeedd');
  assert.equal(value(css, '--link'), '#ff8800');
  assert.equal(value(css, '--line'), 'rgb(255 238 221 / 0.2)');
  assert.equal(value(css, '--glass'), 'rgb(16 32 48 / 0.8)');
  const soft = rgb(value(css, '--soft'));
  assert.ok(soft.every((part, i) => part > rgb('#203040')[i]! && part < rgb('#ffeedd')[i]!), 'quieter text lies between box and text');
  assert.equal(value(css, '--red'), 'left alone');
  assert.equal(value(css, '--on-video'), 'left alone', 'what lies on top of a video keeps its colour');
});

test('a light background makes a light theme', () => {
  const light = paletteFor(look('custom', { background: '#fff8e7', boxes: '#ffffff', text: '#222222' }))!;
  assert.equal(light.dark, false);
  assert.match(youtubeCss(NAMES, light), /html, \[light\] \{/);
  assert.match(youtubeCss(NAMES, light), /color-scheme: light/);
  const dark = paletteFor(look('custom', { background: '#202020' }))!;
  assert.equal(dark.dark, true);
  assert.match(youtubeCss(NAMES, dark), /html, \[dark\] \{/);
});

test('text can be read in the themes that come with SwayDown', () => {
  for (const theme of ['gray', 'black'] as const) {
    const css = youtubeCss(NAMES, paletteFor(look(theme))!);
    for (const text of ['--text', '--soft', '--link']) {
      for (const on of ['--page', '--box', '--menu']) {
        const ratio = contrast(value(css, text), value(css, on));
        assert.ok(ratio >= 4.5, `${theme}: ${text} on ${on} is ${ratio.toFixed(1)}`);
      }
    }
  }
  assert.equal(contrast('#000000', '#ffffff'), 21);
});

test('SwayDown\'s own panel stays readable whatever somebody picks, so it can always be put right', () => {
  for (const colors of [
    { background: '#000000', boxes: '#000000', text: '#000000', accent: '#000000' },
    { background: '#ffffff', boxes: '#ffffff', text: '#ffffff', accent: '#ffff00' },
    { background: '#808080', boxes: '#808080', text: '#7f7f7f', accent: '#818181' },
  ]) {
    const own = ownColors(paletteFor(look('custom', colors))!);
    for (const [text, on] of [['--text', '--ground'], ['--quiet', '--ground'], ['--text', '--raised'], ['--text', '--well'], ['--on-accent', '--accent'], ['--ink', '--page'], ['--problem', '--ground']] as const) {
      assert.ok(contrast(own[text]!, own[on]!) >= 4.4, `${JSON.stringify(colors)}: ${text} ${own[text]} on ${on} ${own[on]}`);
    }
    assert.ok(contrast(own['--accent']!, own['--ground']!) >= 3);
    assert.ok(contrast(own['--own']!, own['--page']!) >= 3);
  }
});

test('nothing but colours gets into a page', () => {
  const css = youtubeCss({ '--ok': '#0f0f0f', '--bad;} body{display:none': '#0f0f0f', '--worse': 'red;} body{display:none}' }, paletteFor(look('black'))!);
  assert.equal(css.includes('display:none'), false);
  assert.equal(value(css, '--ok'), '#000000');
});

test('a settings file with odd colours falls back to good ones', () => {
  const { look: repaired } = repairSettings({ look: { theme: 'pink', colors: { background: 'red', boxes: '#12', text: '#ABCDEF', accent: 'url(x)' } } });
  const usual = defaultSettings().look;
  assert.deepEqual(repaired, { theme: 'youtube', colors: { ...usual.colors, text: '#abcdef' } });
  assert.equal(repairSettings({ look: { theme: 'black' } }).look.theme, 'black');
});
