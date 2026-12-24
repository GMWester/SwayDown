import assert from 'node:assert/strict';
import { createPrivateKey, X509Certificate } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const page = readFileSync('tools/android/make-key.html', 'utf8');
const makeKey = new Function(`${/\/\/ <key>(.*?)\/\/ <\/key>/s.exec(page)![1]}; return makeKey;`)() as () => Promise<string>;

test('the page makes a key and a certificate that belong together, for a hundred years', async () => {
  const [key, certificate] = (await makeKey()).split('.').map((part) => Buffer.from(part, 'base64'));
  const read = new X509Certificate(certificate!);
  assert.equal(read.subject, 'CN=SwayDown');
  assert.ok(read.checkPrivateKey(createPrivateKey({ key: key!, format: 'der', type: 'pkcs8' })));
  assert.ok(read.verify(read.publicKey));
  assert.ok(new Date(read.validFrom) < new Date() && new Date(read.validTo).getFullYear() > 2120);
  assert.equal(read.publicKey.asymmetricKeyDetails?.modulusLength, 4096);
});

test('it can reach nobody', () => {
  assert.match(page, /default-src 'none'/);
  assert.doesNotMatch(page, /fetch\(|XMLHttpRequest|src=/);
});

test('GitHub shows the key to nothing but the step that signs, and that runs nobody else\'s code', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/android.yml', import.meta.url), 'utf8').replaceAll('\r', '');
  const steps = workflow.split(/\n {6}- /);
  const given = steps.filter((step) => /\$\{\{ *secrets\.SWAYDOWN_KEY *\}\}/.test(step));
  assert.equal(given.length, 1);
  const commands = given[0]!.split(/run: \|\n/)[1]!;
  assert.match(commands, /tools\/android\/sign\.sh/);
  assert.doesNotMatch(commands, /gradle|npm|npx|node |curl|echo/);
  // Everybody else may only know whether there is one.
  assert.deepEqual([...workflow.matchAll(/secrets\.SWAYDOWN_KEY[^}]*/g)].map(([use]) => use.trim()).sort(), ["secrets.SWAYDOWN_KEY != ''", 'secrets.SWAYDOWN_KEY'].sort());
  // Only what this repository itself pushes gets that far.
  assert.doesNotMatch(workflow, /pull_request/);
});
