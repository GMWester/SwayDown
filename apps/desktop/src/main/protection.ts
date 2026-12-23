// The engine locks every web page into a box of its own, so that a bad one cannot reach anything
// else on the computer. Some Linux systems allow that only for installed programs, and the
// launchers of the portable version and the AppImage then start SwayDown without it. Whoever uses
// it that way should know.

export interface Circumstances {
  platform: NodeJS.Platform;
  packaged: boolean;
  user: number | undefined;
  withoutSandbox: boolean;
}

export function isUnprotected({ platform, packaged, user, withoutSandbox }: Circumstances): boolean {
  return platform === 'linux' && packaged && user !== 0 && withoutSandbox;
}

/** `script` allows it for a portable copy. An AppImage has nothing like that. */
export function unprotectedText(script: string | null): string {
  const quoted = script && `'${script.replaceAll("'", "'\\''")}'`;
  return [
    'Normally every web page is locked into a box of its own, so a bad one cannot reach your files. Your Linux allows that only for installed programs.',
    quoted ? `To allow it for this copy, run this in a terminal and open SwayDown again:\n\nsudo ${quoted}` : 'The .deb version of SwayDown has this protection. It can use the same data.',
  ].join('\n\n');
}
