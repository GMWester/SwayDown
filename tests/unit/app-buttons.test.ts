import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mentionsApp, withoutAppButtons } from '../../packages/core/src/app-buttons.ts';

const button = (title: string, innertubeCommand: object) => ({ buttonViewModel: { title, onTap: { innertubeCommand } } });
const app = { commandMetadata: { webCommandMetadata: { url: 'intent://m.youtube.com/watch?v=a#Intent;package=com.google.android.youtube;end;' } }, nativeAppDeeplinkEndpoint: { url: 'intent://…', timeoutMs: 3000 } };
const titles = (value: unknown): string[] => (JSON.stringify(value).match(/(?<="title":")[^"]+/g) ?? []);

test('the dialog YouTube shows without an account keeps everything but the way into its app', () => {
  // As YouTube sends it with every Short, for "Subscribe" and "Like".
  const dialog = {
    customContent: {
      linearLayoutViewModel: {
        items: [
          { basicContentViewModel: { paragraphs: [{ text: { content: 'Access all features and get a seamless experience' } }] } },
          {
            linearLayoutViewModel: {
              items: [
                button('Open YouTube app', app),
                { linearLayoutViewModel: { items: [button('Cancel', { dismissDialogEndpoint: {} }), button('Sign in', { signInEndpoint: { nextEndpoint: { watchEndpoint: { videoId: 'a' } } } })] } },
              ],
            },
          },
        ],
      },
    },
  };
  withoutAppButtons({ overlay: { onTap: { showDialogCommand: { inlineContent: { dialogViewModel: dialog } } } } });
  assert.deepEqual(titles(dialog), ['Cancel', 'Sign in']);
  assert.equal(dialog.customContent.linearLayoutViewModel.items.length, 2);
});

test('older kinds of buttons and entries go, too, and nothing else does', () => {
  const answer = {
    menu: { items: [{ menuNavigationItemRenderer: { title: 'Open App', navigationEndpoint: app } }, { menuNavigationItemRenderer: { title: 'Settings', navigationEndpoint: { urlEndpoint: { url: '/account' } } } }] },
    buttons: [{ buttonRenderer: { title: 'Open App', serviceEndpoint: app } }, { buttonRenderer: { title: 'Open App', command: app } }],
    // Something that only mentions the app deep inside is not a button for it.
    contents: [{ videoRenderer: { title: 'A video', navigationEndpoint: { watchEndpoint: { videoId: 'a' } }, menu: { items: [{ buttonRenderer: { title: 'Open App', endpoint: app } }] } } }],
    list: [1, 'two', null, [], {}],
  };
  withoutAppButtons(answer);
  assert.deepEqual(titles(answer), ['Settings', 'A video']);
  assert.deepEqual(answer.buttons, []);
  assert.deepEqual(answer.list, [1, 'two', null, [], {}]);
});

test('a dialog that opens by itself to send people to the app does not open', () => {
  // As YouTube sent it with a Short: "Get the best experience", and "Watch in YouTube app" below.
  const send = { showDialogCommand: { panelLoadingStrategy: { inlineContent: { dialogViewModel: { customContent: { bkaEnforcementMessageViewModel: { title: { content: 'Get the best experience' }, primaryButton: { title: 'Watch in YouTube app', onTap: { innertubeCommand: app } } } } } } } } };
  const byLink = { showDialogCommand: { dialogViewModel: { primaryButton: { onTap: { innertubeCommand: { urlEndpoint: { url: 'intent://m.youtube.com/shorts/a#Intent;package=com.google.android.youtube;scheme=vnd.youtube;end;' } } } } } } };
  const other = { showDialogCommand: { dialogViewModel: { title: 'Something YouTube has to say' } } };
  const next = { appendContinuationItemsAction: { continuationItems: [{ reelItemRenderer: { videoId: 'b', menu: { items: [button('Open YouTube app', app), button('Report', {})] } } }] } };
  const answer = { onResponseReceivedActions: [next, send, other, byLink] };
  withoutAppButtons(answer);
  assert.deepEqual(answer.onResponseReceivedActions, [next, other]);
  assert.deepEqual(titles(next), ['Report']);
});

test('the quick question says yes whenever there is something to do', () => {
  assert.ok(mentionsApp(JSON.stringify({ a: app })));
  assert.ok(mentionsApp('"url":"intent://m.youtube.com/#Intent;package=com.google.android.youtube;end;"'));
  assert.ok(!mentionsApp('{"url":"/watch?v=a","title":"The YouTube app explained"}'));
});

test('data that is no object is left alone', () => {
  for (const value of [null, undefined, 'text', 1, true]) assert.doesNotThrow(() => withoutAppButtons(value));
});
