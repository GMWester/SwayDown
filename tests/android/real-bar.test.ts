import { pause, phoneTest } from './harness.ts';

phoneTest('the real bar', async (phone) => {
  await pause(6000);
  const ask = async (name: string, code: string) => console.log(`BAR ${name} ${JSON.stringify(await phone.page.evaluate(code).catch((error: Error) => error.message))}`);
  const bar = `document.querySelector('ytm-pivot-bar-renderer')?.outerHTML`;
  await ask('html', bar);
  await ask('styles', `(() => { const bar = document.querySelector('ytm-pivot-bar-renderer'); const read = (one) => { const s = getComputedStyle(one); return [one.className || one.tagName, s.display, s.width, s.height, s.flex, s.justifyContent, s.color, s.fontSize].join(' | '); }; return [bar, ...bar.querySelectorAll('*')].slice(0, 22).map(read); })()`);
  await phone.page.evaluate('window.mark = 1');
  await ask('command', `window.dispatchEvent(new CustomEvent('yt-innertube-command', { detail: { browseEndpoint: { browseId: 'FEsubscriptions' }, commandMetadata: { webCommandMetadata: { url: '/feed/subscriptions', webPageType: 'WEB_PAGE_TYPE_SUBSCRIPTIONS', rootVe: 96368 } } } }))`);
  await pause(5000);
  await ask('after', `[location.href, window.mark, document.body.innerText.slice(0, 200), [...document.querySelectorAll('.pivot-bar-item-tab')].map((one) => [one.className, one.getAttribute('aria-selected')])]`);
  console.log(`PHOTO subscriptions ${(await phone.photo()).toString('base64')}`);
  await phone.page.touch('.pivot-bar-item-tab');
  await pause(5000);
  await ask('home', `[location.href, window.mark, [...document.querySelectorAll('.pivot-bar-item-tab')].map((one) => [one.className, one.getAttribute('aria-selected')])]`);
  // What a card of the page's own is: does the bar stay the same element?
  await ask('watch', `(() => { window.kept = document.querySelector('ytm-pivot-bar-renderer'); window.dispatchEvent(new CustomEvent('yt-innertube-command', { detail: { watchEndpoint: { videoId: 'aqz-KE-bpKQ' }, commandMetadata: { webCommandMetadata: { url: '/watch?v=aqz-KE-bpKQ', webPageType: 'WEB_PAGE_TYPE_WATCH', rootVe: 3832 } } } })); })()`);
  await pause(5000);
  await ask('on a video', `[location.href, window.mark, Boolean(document.querySelector('ytm-pivot-bar-renderer'))]`);
  await phone.key('BACK');
  await pause(4000);
  await ask('back', `[location.href, window.mark, document.querySelector('ytm-pivot-bar-renderer') === window.kept]`);
  await ask('languages', `[document.documentElement.lang, navigator.language, window.ytcfg?.get?.('HL')]`);
}, { real: true, minutes: 4 });
