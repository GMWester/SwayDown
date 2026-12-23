// YouTube's bar at the bottom. The stand-in draws it as YouTube's page does: from data it asks for.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { Answer, Request } from '../stand-in/internet.ts';
import { html, phoneTest, until, type Phone } from './harness.ts';

const guide = readFileSync(new URL('../fixtures/phone-guide.json', import.meta.url), 'utf8');
/** The same, should YouTube have the subscriptions in it itself. */
const guideWithThem = guide.replaceAll('FEshorts', 'FEsubscriptions').replaceAll('pivot-shorts', 'pivot-own').replaceAll('"Shorts"', '"Subscriptions"');

const site = (account: boolean, data = guide) => ({ url }: Request): Answer => {
  if (url.pathname === '/youtubei/v1/guide') return { headers: { 'content-type': 'application/json' }, body: data };
  return html(
    `<h1>${url.pathname}</h1>
    <ytm-pivot-bar-renderer></ytm-pivot-bar-renderer>
    <script>
      const ytcfg = window.ytcfg = { data: { HL: 'en', LOGGED_IN: ${account} }, get: (name) => ytcfg.data[name] };
      const open = (address) => { history.pushState(null, '', address); document.querySelector('h1').textContent = location.pathname; };
      const draw = ({ pivotBarItemRenderer: { targetId, title, navigationEndpoint } }) => {
        const tab = document.createElement('div');
        tab.className = 'pivot-bar-item-tab ' + targetId;
        tab.textContent = title.runs[0].text;
        tab.onclick = () => open(navigationEndpoint.commandMetadata.webCommandMetadata.url);
        const entry = document.createElement('ytm-pivot-bar-item-renderer');
        entry.append(tab);
        document.querySelector('ytm-pivot-bar-renderer').append(entry);
      };
      fetch('/youtubei/v1/guide', { method: 'POST' }).then((answer) => answer.text()).then((text) => JSON.parse(text).items[0].pivotBarRenderer.items.forEach(draw));
    </script>`,
    `<meta name="viewport" content="width=device-width, initial-scale=1">
    <style>ytm-pivot-bar-renderer { position: fixed; inset: auto 0 0; height: 56px; display: flex; } ytm-pivot-bar-item-renderer { flex: 1; } .pivot-bar-item-tab { line-height: 56px; }</style>`,
  );
};

/** What is written in the bar, once it is there. */
const bar = (phone: Phone) =>
  until(async () => {
    const words = await phone.page.evaluate<string[]>(`[...document.querySelectorAll('.pivot-bar-item-tab')].filter((one) => one.checkVisibility()).map((one) => one.textContent)`);
    return words.length > 0 && words;
  }, 'the bar at the bottom');

phoneTest('the bar at the bottom has the subscriptions, and they open like the rest', async (phone) => {
  assert.deepEqual(await bar(phone), ['Home', 'Shorts', 'Subscriptions', 'Library']);
  await phone.page.evaluate('window.mark = 1');
  await phone.page.touch('.pivot-subs');
  await until(() => phone.page.evaluate(`document.querySelector('h1').textContent === '/feed/subscriptions'`), 'the subscriptions');
  assert.equal(await phone.page.evaluate('window.mark'), 1, 'without loading the page anew');
}, { site: site(true) });

phoneTest('subscriptions YouTube has in the bar itself are there once, and the switch takes them out too', async (phone) => {
  assert.deepEqual(await bar(phone), ['Home', 'Subscriptions', 'Library']);
  await phone.flick('Subscriptions');
  assert.deepEqual(await bar(phone), ['Home', 'Library']);
}, { site: site(true, guideWithThem) });

phoneTest('without an account the subscriptions lead to signing in, and from there back to them', async (phone) => {
  await bar(phone);
  await phone.page.touch('.pivot-subs');
  await until(() => phone.requests.some(({ url }) => url.pathname === '/signin' && url.searchParams.get('next') === '/feed/subscriptions'), 'the sign-in page');
}, { site: site(false) });

phoneTest('Shorts and the subscriptions can be taken out of the bar and put back', async (phone) => {
  await phone.flick('Shorts');
  assert.deepEqual(await bar(phone), ['Home', 'Subscriptions', 'Library']);
  await phone.flick('Subscriptions');
  assert.deepEqual(await bar(phone), ['Home', 'Library']);
  await phone.flick('Shorts');
  assert.deepEqual(await bar(phone), ['Home', 'Shorts', 'Library']);
}, { site: site(true) });
