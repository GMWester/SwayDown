// Where on the page a video's picture is. The phone apps cut it out for their small player and have to
// know what a finger touches.

export interface Place {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The part of a player that a picture of this size fills. The rest is black. */
export function pictureIn(player: Place, width: number, height: number): Place {
  if (!width || !height) return player;
  const scale = Math.min(player.width / width, player.height / height);
  const [across, down] = [width * scale, height * scale];
  return { x: player.x + (player.width - across) / 2, y: player.y + (player.height - down) / 2, width: across, height: down };
}

/** Tells where the picture is on the display, in the page's own measure, now and whenever that changes. */
export function watchPlace(tell: (place: Place) => void): void {
  let last = '';
  const look = () => {
    const video = document.querySelector<HTMLVideoElement>('#movie_player video') ?? document.querySelector('video');
    const player = video?.getBoundingClientRect();
    if (!video || !player?.width || !player.height || document.fullscreenElement) return;
    sizes.observe(video);
    // A picture that is cropped to its player leaves no black.
    const cropped = getComputedStyle(video).objectFit !== 'contain';
    const { x, y, width, height } = cropped ? player : pictureIn(player, video.videoWidth, video.videoHeight);
    const place = { x, y, width, height };
    const now = JSON.stringify(place);
    if (now === last) return;
    last = now;
    tell(place);
  };
  const sizes = new ResizeObserver(look);
  // The picture gets its size later than the player, and may change it with every video.
  for (const kind of ['loadedmetadata', 'resize', 'playing']) document.addEventListener(kind, look, true);
  addEventListener('resize', look);
  document.addEventListener('fullscreenchange', () => requestAnimationFrame(look));
}

/**
 * Tells of every touch whether the finger is on the page itself, with nothing left to scroll back. Then
 * a movement down means nothing to the page. Whatever lies above the page has uses of its own for it.
 */
export function watchFingers(tell: (free: boolean) => void): void {
  addEventListener(
    'touchstart',
    ({ target, touches }) => {
      let free = touches.length === 1 && scrollY <= 0;
      for (let one = target instanceof Element ? target : null; free && one; one = one.parentElement) {
        free = one.scrollTop <= 0 && getComputedStyle(one).position !== 'fixed';
      }
      tell(free);
    },
    { capture: true, passive: true },
  );
}

/** Tells how high YouTube's bar at the bottom is, in the page's own measure, now and whenever that changes. */
export function watchBar(tell: (height: number) => void): void {
  let last = -1;
  let waiting = false;
  const look = () => {
    waiting = false;
    const shown = document.querySelector('ytm-pivot-bar-renderer');
    if (shown) sizes.observe(shown);
    const bar = shown?.getBoundingClientRect();
    // One that has slid out of sight takes no room.
    const height = bar && bar.height && bar.top < innerHeight ? innerHeight - bar.top : 0;
    if (Math.abs(height - last) < 1) return;
    last = height;
    tell(height);
  };
  const soon = () => {
    if (waiting) return;
    waiting = true;
    setTimeout(look, 200);
  };
  const sizes = new ResizeObserver(soon);
  new MutationObserver(soon).observe(document, { childList: true, subtree: true });
  addEventListener('resize', soon);
  // It may slide in and out.
  document.addEventListener('transitionend', soon, true);
  soon();
}
