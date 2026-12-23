// Tells whether something on the page can be heard, and passes on orders to it.

const CHANGES = ['play', 'playing', 'pause', 'ended', 'emptied', 'volumechange'];

const audible = (video: HTMLVideoElement) => !video.paused && !video.ended && !video.muted && video.volume > 0;

export function followPlayback(tell: (playing: boolean) => void): (order: 'toggle' | 'next' | 'pause') => void {
  /** The one that was heard last. Previews that play without sound do not count. */
  let last: HTMLVideoElement | null = null;
  let told = false;
  const look = ({ target }: Event) => {
    if (!(target instanceof HTMLVideoElement)) return;
    if (audible(target)) last = target;
    const now = [...document.querySelectorAll('video')].some(audible);
    if (now !== told) tell((told = now));
  };
  // These do not travel up the page, but they can be caught on their way down.
  for (const change of CHANGES) document.addEventListener(change, look, true);

  return (order) => {
    if (order === 'next') return void document.querySelector<HTMLElement>('#movie_player .ytp-next-button')?.click();
    const video = last?.isConnected ? last : document.querySelector('video');
    if (video && !video.paused) video.pause();
    else if (order === 'toggle') void video?.play();
  };
}
