// Makes every link that leaves YouTube's page the plain one: through its Copy button, through its
// buttons for other sites, or by somebody copying text by hand.

import { cleanLink, cleanText } from '../../../core/src/clean-links.ts';
import { isYouTubeHost } from '../../../core/src/youtube-url.ts';

/** Changes what a built-in function is given, and leaves it looking like the original. */
function rewrite<Values extends unknown[], Result>(owner: object | undefined, name: string, change: (values: Values) => Values): void {
  const original = (owner as Record<string, unknown> | undefined)?.[name];
  if (!owner || typeof original !== 'function') return;
  Object.defineProperty(owner, name, {
    configurable: true,
    enumerable: true,
    writable: true,
    value: new Proxy(original as (...values: Values) => Result, {
      apply: (target, self, values: Values) => Reflect.apply(target, self, change(values)),
    }),
  });
}

rewrite<[string], Promise<void>>(globalThis.Clipboard?.prototype, 'writeText', ([text]) => [cleanText(String(text))]);

rewrite<[ClipboardItem[]], Promise<void>>(globalThis.Clipboard?.prototype, 'write', ([items]) => [
  items.map((item) => {
    const texts = item.types.filter((type) => type.startsWith('text/'));
    if (!texts.length) return item;
    return new ClipboardItem(
      Object.fromEntries(
        item.types.map((type) => [
          type,
          texts.includes(type)
            ? item.getType(type).then(async (blob) => new Blob([cleanText(await blob.text())], { type }))
            : item.getType(type),
        ]),
      ),
    );
  }),
]);

// Phones have a share window of their own, and the page tells it what to share.
rewrite<[ShareData?], Promise<void>>(globalThis.Navigator?.prototype, 'share', ([data]) => [
  data && { ...data, ...(data.url && { url: cleanText(data.url) }), ...(data.text && { text: cleanText(data.text) }) },
]);

// Addresses of other sites, such as those for sharing there, carry the video's link inside them.
function outside(address: string): string {
  const url = URL.parse(address, location.href);
  return url && !isYouTubeHost(url.hostname) ? cleanLink(url.href) : address;
}

rewrite<[(string | URL)?, string?, string?], Window | null>(globalThis, 'open', ([address, ...rest]) => [address && outside(String(address)), ...rest]);

addEventListener(
  'click',
  ({ target }) => {
    const link = target instanceof Element ? target.closest<HTMLAnchorElement>('a[href]') : null;
    const plain = link && outside(link.href);
    if (plain && plain !== link.href) link.href = plain;
  },
  true,
);

// The Share dialog shows its link in a field nobody can type in. Its value is set by script,
// so that is the moment to clean it.
const value = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
if (value?.set) {
  const set = value.set;
  Object.defineProperty(HTMLInputElement.prototype, 'value', {
    ...value,
    set(this: HTMLInputElement, text: unknown) {
      set.call(this, this.readOnly && typeof text === 'string' ? cleanText(text) : text);
    },
  });
}

// Ctrl+C, the right-click menu, and pages that copy the old way all end up here. Listening on
// the window comes last, after the page has had its say.
for (const kind of ['copy', 'cut'] as const) {
  addEventListener(kind, (event) => {
    const { clipboardData } = event;
    if (!clipboardData) return;
    if (event.defaultPrevented) {
      // The page chose the text itself.
      for (const type of ['text/plain', 'text/html']) {
        const text = clipboardData.getData(type);
        if (text) clipboardData.setData(type, cleanText(text));
      }
      return;
    }
    const { text, html } = selected();
    const cleaned = cleanText(text);
    // Without a link in it, the browser does this better than any script.
    if (cleaned === text) return;
    clipboardData.setData('text/plain', cleaned);
    if (html) clipboardData.setData('text/html', cleanText(html));
    event.preventDefault();
    if (kind === 'cut') document.execCommand('delete');
  });
}

function selected(): { text: string; html: string } {
  const field = document.activeElement;
  if (field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement) {
    try {
      return { text: field.value.slice(field.selectionStart ?? 0, field.selectionEnd ?? 0), html: '' };
    } catch {
      return { text: '', html: '' };
    }
  }
  const selection = getSelection();
  if (!selection?.rangeCount) return { text: '', html: '' };
  const holder = document.createElement('div');
  for (let i = 0; i < selection.rangeCount; i += 1) holder.append(selection.getRangeAt(i).cloneContents());
  return { text: selection.toString(), html: holder.innerHTML };
}
