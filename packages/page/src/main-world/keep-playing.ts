// YouTube pauses after a while without a click and asks "Continue watching?". That is no use
// to somebody who is listening while they do something else.

declare global {
  interface Window {
    /** Where YouTube notes when somebody last did something, in milliseconds. */
    _lact?: number;
  }
}

/** Longer than any pause between a click and what YouTube puts on screen because of it. */
const QUIET = 30_000;

let lastTouched = -Infinity;
for (const kind of ['pointerdown', 'keydown', 'wheel', 'touchstart']) {
  addEventListener(kind, () => (lastTouched = performance.now()), { capture: true, passive: true });
}

// A video that plays counts as somebody being there. YouTube sets this up itself first; until
// then it is left alone.
document.addEventListener(
  'timeupdate',
  (event) => {
    if (typeof window._lact === 'number' && event.target instanceof HTMLVideoElement && !event.target.paused) {
      window._lact = Date.now();
    }
  },
  true,
);

// Should it ask all the same, the answer is yes. It is recognised by how it comes about, not by
// its words, which are different in every language: nobody touched anything, the video stopped,
// and there is only one thing to answer.
function answer(dialog: Element): void {
  const buttons = [...dialog.querySelectorAll('button')].filter((button) => button.checkVisibility());
  const video = [...document.querySelectorAll('video')].find((one) => one.currentTime > 0 || one.srcObject);
  const [only] = buttons;
  if (only && buttons.length === 1 && video?.paused && performance.now() - lastTouched > QUIET) only.click();
}

new MutationObserver((changes) => {
  for (const { addedNodes } of changes) {
    for (const node of addedNodes) {
      if (!(node instanceof Element)) continue;
      const dialog = node.matches('yt-confirm-dialog-renderer') ? node : node.querySelector('yt-confirm-dialog-renderer');
      // Its buttons may be drawn a moment after the dialog itself.
      if (dialog) setTimeout(() => answer(dialog), 250);
    }
  }
}).observe(document, { childList: true, subtree: true });

export {};
