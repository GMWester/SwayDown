import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { appTest, html, launchApp, temporaryFolder, until, type Running } from './harness.ts';

const PLAIN = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ';

/** YouTube's Share dialog, with every way it has of handing out a link. */
const page = html(`
  <button id="share" onclick="open_()">Share</button>
  <p id="text">Look at https://youtu.be/aqz-KE-bpKQ?si=x now</p>
  <textarea id="comment"></textarea>
  <script>
    function open_() {
      const dialog = document.createElement('div');
      dialog.innerHTML = '<input id="share-url" readonly><label><input type="checkbox" id="start-at">Start at 0:42</label>' +
        '<button id="copy">Copy</button><button id="copy-old">Copy (older)</button><button id="copy-items">Copy (items)</button>';
      document.body.append(dialog);
      const field = dialog.querySelector('#share-url');
      const set = (at) => (field.value = 'https://youtu.be/aqz-KE-bpKQ?si=AbCdEf' + (at ? '&t=42' : ''));
      set(false);
      dialog.querySelector('#start-at').onchange = (e) => set(e.target.checked);
      dialog.querySelector('#copy').onclick = () => navigator.clipboard.writeText('https://youtu.be/aqz-KE-bpKQ?si=AbCdEf').then(() => (document.title = 'copied'));
      dialog.querySelector('#copy-old').onclick = () => { field.select(); document.execCommand('copy'); document.title = 'copied'; };
      dialog.querySelector('#copy-items').onclick = () => navigator.clipboard.write([new ClipboardItem({ 'text/plain': new Blob(['https://youtu.be/aqz-KE-bpKQ?si=AbCdEf'], { type: 'text/plain' }) })]).then(() => (document.title = 'copied'));
    }
  </script>`);

const clipboard = (it: Running) => it.app.evaluate(({ clipboard }) => clipboard.readText());
const clear = (it: Running) => it.app.evaluate(({ clipboard }) => clipboard.writeText('nothing yet'));

async function withDialog(run: (it: Running) => Promise<void>, settings: unknown = {}) {
  const data = temporaryFolder('data');
  writeFileSync(join(data, 'settings.json'), JSON.stringify(settings));
  const it = await launchApp({ site: () => page, data });
  try {
    await it.youtube.click('#share');
    await clear(it);
    await run(it);
  } finally {
    await it.close();
  }
}

appTest('every way of copying from the Share dialog gives the plain link', () =>
  withDialog(async (it) => {
    for (const button of ['#copy', '#copy-old', '#copy-items']) {
      await clear(it);
      await it.youtube.click(button);
      assert.equal(await until(async () => (await clipboard(it)) !== 'nothing yet' && clipboard(it), `${button} to copy`), PLAIN, button);
    }
  }));

appTest('the dialog shows the plain link, and keeps a start time that was ticked', () =>
  withDialog(async (it) => {
    const shown = () => it.youtube.inputValue('#share-url');
    assert.equal(await until(async () => (await shown()) === PLAIN && shown(), 'the link to be cleaned'), PLAIN);
    await it.youtube.click('#start-at');
    await until(async () => (await shown()) === `${PLAIN}&t=42`, 'the start time to appear');
    await it.youtube.click('#copy-old');
    await until(async () => (await clipboard(it)) === `${PLAIN}&t=42`, 'the start time to be copied');
    await it.youtube.click('#start-at');
    await until(async () => (await shown()) === PLAIN, 'the start time to go again');
  }));

appTest('copying text by hand cleans the links in it and nothing else', () =>
  withDialog(async (it) => {
    await it.youtube.evaluate(() => getSelection()!.selectAllChildren(document.getElementById('text')!));
    await it.youtube.keyboard.press('ControlOrMeta+c');
    await until(async () => (await clipboard(it)) === `Look at ${PLAIN} now`, 'the cleaned text');

    const plain = 'a &amp; b\n  two  spaces and https://example.com/?si=1';
    await it.youtube.fill('#comment', plain);
    await it.youtube.press('#comment', 'ControlOrMeta+a');
    await it.youtube.press('#comment', 'ControlOrMeta+c');
    await until(async () => (await clipboard(it)) === plain, 'other text to come out unchanged');
    await it.youtube.press('#comment', 'ControlOrMeta+x');
    assert.equal(await it.youtube.inputValue('#comment'), '', 'cutting still removes');
  }));

appTest('switched off, links stay as YouTube made them', () =>
  withDialog(
    async (it) => {
      await it.youtube.click('#copy');
      await until(async () => (await clipboard(it)) === 'https://youtu.be/aqz-KE-bpKQ?si=AbCdEf', 'the untouched link');
      assert.match(await it.youtube.inputValue('#share-url'), /si=AbCdEf/);
    },
    { page: { cleanLinks: false } },
  ));
