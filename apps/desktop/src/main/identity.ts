// How SwayDown names itself to the sites it opens.

/** The engine's own name, without the parts Electron adds. This is what any Chromium browser sends. */
export function engineUserAgent(electronDefault: string): string {
  return electronDefault
    .replace(/(\(KHTML, like Gecko\)) .*?(Chrome\/\d+)[\d.]*/, '$1 $2.0.0.0')
    .replace(/ Electron\/\S+/, '');
}

const FIREFOX = '153.0';

/** Used once, only on Google's sign-in page, when Google refuses the engine's own name. */
export function fallbackUserAgent(platform: NodeJS.Platform): string {
  const system =
    platform === 'win32'
      ? 'Windows NT 10.0; Win64; x64'
      : platform === 'darwin'
        ? 'Macintosh; Intel Mac OS X 10.15'
        : 'X11; Linux x86_64';
  return `Mozilla/5.0 (${system}; rv:${FIREFOX}) Gecko/20100101 Firefox/${FIREFOX}`;
}
