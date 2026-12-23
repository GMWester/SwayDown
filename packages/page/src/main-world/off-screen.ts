// For phones. While the app is not on the display the engine draws nothing, and no longer calls
// the page for new frames. YouTube's page does part of its work in those calls, such as going on
// to the next video. Here a clock makes the calls when the display does not.

/** No display is that slow, so a frame that takes longer is not coming. */
const PATIENCE = 250;

type Callback = (now: number) => void;

const { requestAnimationFrame: request, cancelAnimationFrame: cancel } = window;
/** What waits for the next frame, and what is left of the calls being made right now. */
let waiting = new Map<number, Callback>();
let running = new Map<number, Callback>();
let last = 0;
let frame = 0;
let clock: ReturnType<typeof setTimeout> | undefined;

function run(now: number): void {
  cancel.call(window, frame);
  clearTimeout(clock);
  frame = 0;
  running = waiting;
  waiting = new Map();
  for (const [id, callback] of running) {
    running.delete(id);
    try {
      callback(now);
    } catch (error) {
      reportError(error);
    }
  }
}

window.requestAnimationFrame = new Proxy(request, {
  apply(target, self, given: [Callback]) {
    // Anything but a function is the engine's to complain about.
    if (typeof given[0] !== 'function') return Reflect.apply(target, self, given);
    waiting.set(++last, given[0]);
    if (!frame) {
      frame = request.call(window, run);
      clock = setTimeout(() => run(performance.now()), PATIENCE);
    }
    return last;
  },
});

window.cancelAnimationFrame = new Proxy(cancel, {
  apply(_target, _self, [id]: [number]) {
    waiting.delete(id);
    running.delete(id);
  },
});

// Leaving the app takes the focus from the page for a moment, which YouTube takes for good.
addEventListener(
  'blur',
  (event) => {
    if (event.target === window) event.stopImmediatePropagation();
  },
  true,
);

export {};
