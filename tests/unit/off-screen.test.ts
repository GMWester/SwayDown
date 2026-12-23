import assert from 'node:assert/strict';
import { test } from 'node:test';

type Callback = (now: number) => void;

/** A page whose display draws only when the test says so. */
const display = {
  waiting: new Map<number, Callback>(),
  last: 0,
  draw(now: number) {
    const due = [...display.waiting.values()];
    display.waiting.clear();
    for (const one of due) one(now);
  },
};
const heard: string[] = [];
const listeners: ((event: { target: unknown; stopImmediatePropagation(): void }) => void)[] = [];
const complained: unknown[] = [];
Object.assign(globalThis, {
  window: globalThis,
  requestAnimationFrame: (callback: Callback) => {
    if (typeof callback !== 'function') throw new TypeError('not a function');
    display.waiting.set(++display.last, callback);
    return display.last;
  },
  cancelAnimationFrame: (id: number) => void display.waiting.delete(id),
  addEventListener: (_kind: string, listener: (typeof listeners)[number]) => void listeners.push(listener),
  reportError: (error: unknown) => void complained.push(error),
});
await import('../../packages/page/src/main-world/off-screen.ts');

const ask = globalThis.requestAnimationFrame;
const cancel = globalThis.cancelAnimationFrame;
const wait = (milliseconds: number) => new Promise((done) => setTimeout(done, milliseconds));

test('with a display that draws, everything runs with its frames, in order and with one time', async () => {
  const ran: string[] = [];
  ask((now) => {
    ran.push(`first ${now}`);
    // What is asked for during a frame waits for the next one.
    ask((now) => ran.push(`later ${now}`));
  });
  ask((now) => ran.push(`second ${now}`));
  assert.equal(display.waiting.size, 1);
  display.draw(16);
  assert.deepEqual(ran, ['first 16', 'second 16']);
  display.draw(33);
  assert.deepEqual(ran, ['first 16', 'second 16', 'later 33']);
  await wait(300);
  assert.equal(ran.length, 3, 'and not once more by the clock');
});

test('without one the clock makes the calls, again and again', async () => {
  let calls = 0;
  let going = true;
  const again = () => {
    calls += 1;
    if (going) ask(again);
  };
  ask(again);
  await wait(900);
  assert.ok(calls >= 2 && calls <= 4, `${calls} calls`);
  assert.equal(display.waiting.size, 1, 'the display is asked all the same');
  // Back on the display it goes on with its frames.
  const before = calls;
  going = false;
  display.draw(1000);
  assert.equal(calls, before + 1);
});

test('what is cancelled does not run, not even when it is cancelled in the same frame', () => {
  const ran: string[] = [];
  const never = ask(() => ran.push('never'));
  ask(() => {
    ran.push('this');
    cancel(neither);
  });
  const neither = ask(() => ran.push('neither'));
  cancel(never);
  cancel(12345);
  display.draw(1);
  assert.deepEqual(ran, ['this']);
});

test('a mistake in one does not stop the others', () => {
  const ran: string[] = [];
  const mistake = new Error('a mistake');
  ask(() => {
    throw mistake;
  });
  ask(() => ran.push('this'));
  display.draw(1);
  assert.deepEqual(ran, ['this']);
  assert.deepEqual(complained, [mistake]);
  assert.throws(() => ask(undefined as unknown as Callback), TypeError);
});

test('it looks like the engine\'s own, and the page never hears that the window lost the focus', () => {
  assert.equal(ask.name, 'requestAnimationFrame');
  const event = (target: unknown) => ({ target, stopImmediatePropagation: () => void heard.push('stopped') });
  for (const listener of listeners) {
    listener(event(globalThis));
    listener(event({ field: true }));
  }
  assert.deepEqual(heard, ['stopped']);
});
