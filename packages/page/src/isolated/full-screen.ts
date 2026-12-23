// Nothing but the video in full screen.

/**
 * YouTube's player lets a row of suggestions stick out at the bottom edge whenever its controls
 * show, more of it while the video is paused, and moves the controls up to make room. This lets
 * the row stick out by nothing. Scrolling down still brings it in, and a player that does not
 * fill the screen stays as it is.
 */
export const PLAIN_FULL_SCREEN = `
  .ytp-fullscreen.ytp-fullscreen-grid-peeking { --ytp-grid-peek-height: 0px !important; }
  .ytp-fullscreen.ytp-fullscreen-grid-peeking:not(.ytp-grid-scrolling) .ytp-gradient-bottom { display: none !important; }
`;

/** Scroll bars are an edge too. */
export const NO_SCROLL_BAR = 'html, body { scrollbar-width: none !important; }';
