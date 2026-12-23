// What closing the window means.

export interface CloseState {
  /** Something can be heard. */
  playing: boolean;
  downloading: boolean;
  keepPlayingWhenClosed: boolean;
  platform: NodeJS.Platform;
}

export function onCloseAction({ playing, downloading, keepPlayingWhenClosed, platform }: CloseState): 'hide' | 'quit' | 'ask' {
  // Mac apps stay open without a window until somebody quits them.
  if (platform === 'darwin') return 'hide';
  if (playing && keepPlayingWhenClosed) return 'hide';
  return downloading ? 'ask' : 'quit';
}
