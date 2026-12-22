// Handing a sign-in to the downloader, for the videos that need one.

export interface Cookie {
  name: string;
  value: string;
  domain?: string;
  hostOnly?: boolean;
  path?: string;
  secure?: boolean;
  httpOnly?: boolean;
  /** In seconds. Missing for a cookie that ends with the session. */
  expirationDate?: number;
}

export function netscapeCookies(cookies: readonly Cookie[]): string {
  const lines = cookies
    .map(({ name, value, domain = '', hostOnly = false, path = '/', secure = false, httpOnly = false, expirationDate = 0 }) => [
      `${httpOnly ? '#HttpOnly_' : ''}${domain}`,
      hostOnly ? 'FALSE' : 'TRUE',
      path,
      secure ? 'TRUE' : 'FALSE',
      String(Math.floor(expirationDate)),
      name,
      value,
    ])
    .filter((fields) => !fields.some((field) => /[\t\r\n]/.test(field)))
    .map((fields) => fields.join('\t'));
  return ['# Netscape HTTP Cookie File', ...lines, ''].join('\n');
}
