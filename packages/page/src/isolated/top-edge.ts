// In full screen the bar stays away until the mouse touches the top edge of the screen.

/** This close counts as touching. */
const EDGE = 2;

/**
 * Tells when the mouse arrives at the top edge, and when it leaves it again: when it is further down
 * than `until`, so that it can move about on the bar itself.
 */
export function followTopEdge(tell: (atTop: boolean) => void, until = EDGE): void {
  let atTop = false;
  addEventListener(
    'pointermove',
    ({ clientY }) => {
      const now = clientY <= (atTop ? until : EDGE);
      if (now !== atTop) tell((atTop = now));
    },
    { capture: true, passive: true },
  );
}
