import assert from 'node:assert/strict';
import { appTest, html, launchApp, until, type Answer, type Request } from './harness.ts';

const SIGN_IN = '/v3/signin/identifier';
const REJECTED = '/v3/signin/rejected';

/** Google's sign-in, reduced to the one decision that matters here. */
function google(accepts: (request: Request) => boolean) {
  return (request: Request): Answer => {
    if (request.url.hostname !== 'accounts.google.com') {
      return html('<a id="in" href="https://accounts.google.com/v3/signin/identifier?continue=https%3A%2F%2Fwww.youtube.com%2Fdone">Sign in</a>');
    }
    if (request.url.pathname === REJECTED) return html("<h1>Couldn't sign you in</h1>");
    if (accepts(request)) return html('<h1>Sign in</h1><input type="email"><script>window.seen = Object.keys(window).filter((k) => /sway/i.test(k))</script>');
    return { status: 302, headers: { location: `https://accounts.google.com${REJECTED}${request.url.search}` } };
  };
}

const attempts = (requests: Request[]) =>
  requests.filter((request) => request.url.hostname === 'accounts.google.com' && !request.url.pathname.startsWith(REJECTED));

appTest('signs in as the engine it is when Google accepts that', async () => {
  const it = await launchApp({ site: google(() => true) });
  try {
    await it.youtube.click('#in');
    await it.youtube.getByRole('heading', { name: 'Sign in' }).waitFor();
    assert.equal(new URL(it.youtube.url()).pathname, SIGN_IN);
    assert.equal(attempts(it.requests).length, 1);
    assert.match(attempts(it.requests)[0]!.headers['user-agent']!, /Chrome\//);
    assert.deepEqual(await it.youtube.evaluate(() => (globalThis as unknown as { seen: string[] }).seen), [], 'no SwayDown code on the page that takes the password');
  } finally {
    await it.close();
  }
});

appTest('tries once more under another name when Google refuses', async () => {
  const it = await launchApp({ site: google((request) => /Firefox/.test(request.headers['user-agent'] ?? '')) });
  try {
    await it.youtube.click('#in');
    await it.youtube.getByRole('heading', { name: 'Sign in' }).waitFor();
    const [first, second, ...more] = attempts(it.requests);
    assert.match(first!.headers['user-agent']!, /Chrome\//);
    assert.match(second!.headers['user-agent']!, /Firefox\//);
    assert.deepEqual(Object.keys(second!.headers).filter((name) => name.startsWith('sec-ch-ua')), []);
    assert.equal(second!.url.searchParams.get('continue'), 'https://www.youtube.com/done', 'still returns to where the person was');
    assert.deepEqual(more, []);

    await it.youtube.goto('https://www.youtube.com/');
    await until(
      async () =>
        /Chrome\//.test(it.requests.findLast((r) => r.url.hostname === 'www.youtube.com')!.headers['user-agent']!) &&
        /Chrome\//.test(await it.youtube.evaluate(() => navigator.userAgent)),
      'the other name to be used for the sign-in page only',
    );
  } finally {
    await it.close();
  }
});

appTest('says so when Google refuses twice, and does not keep trying', async () => {
  const it = await launchApp({ site: google(() => false) });
  try {
    await it.youtube.click('#in');
    await it.bar.getByText('Google refused the sign-in').waitFor();
    await new Promise((done) => setTimeout(done, 600));
    assert.equal(attempts(it.requests).length, 2);

    await it.youtube.goto('https://www.youtube.com/');
    await it.youtube.click('#in');
    await until(() => attempts(it.requests).length === 4, 'a later try by the person to get its own two attempts');
  } finally {
    await it.close();
  }
});
