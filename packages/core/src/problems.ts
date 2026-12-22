// Turns what the downloader says when it fails into something a person can act on.

export type ProblemKind =
  | 'needs-account'
  | 'robot-check'
  | 'upcoming'
  | 'unavailable'
  | 'copy-protected'
  | 'offline'
  | 'disk-full'
  | 'folder'
  | 'outdated'
  | 'unknown';

export interface Problem {
  kind: ProblemKind;
  message: string;
  /** The original words, for whoever wants to look into it. */
  detail: string;
}

/** The first that fits counts, so the more exact ones come first. */
const KNOWN: [pattern: RegExp, kind: ProblemKind, message: string][] = [
  [/confirm you.{1,3}re not a bot|captcha challenge|rate-limited|content isn't available, try again later/i, 'robot-check',
    'YouTube wants to be sure you are not a robot. Waiting a while usually helps, and so does using your account for this download.'],
  [/confirm your age|age-restricted|inappropriate for some users/i, 'needs-account',
    'YouTube only shows this video to signed-in people who are old enough.'],
  [/playlist (does not exist|is private|type is unviewable)|channel\/playlist does not exist/i, 'needs-account',
    'This playlist is private, or it is gone. If it is yours, your account can open it.'],
  [/private video/i, 'needs-account', 'This video is private. Only people it was shared with can download it.'],
  [/members-only|available to this channel's members/i, 'needs-account', "This video is for the channel's members."],
  [/live event will begin|premieres in|premiere will begin/i, 'upcoming', "This video hasn't started yet. It can be downloaded once it is over."],
  [/DRM protected/i, 'copy-protected', "This video is copy-protected, so it can't be downloaded."],
  [/in your country|geo.?restricted/i, 'unavailable', "This video isn't available in your country."],
  [/no space left|not enough space|ENOSPC|WinError 112\b/i, 'disk-full', 'There is no room left on the disk. Free some up, or choose another folder.'],
  [/permission denied|read-only file system|EACCES|EPERM|EROFS|access is denied|WinError 5\b/i, 'folder',
    "SwayDown isn't allowed to save in that folder. Choose another one."],
  [/name resolution|getaddrinfo|network is unreachable|connection (refused|reset|aborted)|timed out|unable to connect|ENOTFOUND|ERR_INTERNET|WinError 100\d\d\b/i, 'offline',
    'The connection was lost. Check your internet, then try again.'],
  [/HTTP Error 403|requested format is not available|failed to extract|no video formats found|unable to extract|signature extraction|challenge solving failed/i, 'outdated',
    'YouTube changed something and SwayDown has to catch up. It checks for updates by itself, so please try again in a while.'],
  [/video unavailable|has been removed|no longer available|not available|account.{1,40}terminated/i, 'unavailable', "This video isn't available any more."],
  [/sign in|login required/i, 'needs-account', 'YouTube only shows this video to signed-in people.'],
];

/** An explanation for something SwayDown found out by itself. */
export function problem(kind: ProblemKind, detail: string, message?: string): Problem {
  return { kind, message: message ?? KNOWN.find(([, known]) => known === kind)?.[2] ?? UNKNOWN, detail };
}

const UNKNOWN = 'Something went wrong that SwayDown does not recognise. Trying again may help.';

export function explainProblem(said: string): Problem {
  const errors = said.split('\n').filter((line) => /error/i.test(line));
  const detail = (errors.length ? errors : said.split('\n')).join('\n').trim().slice(-2000);
  const [, kind, message] = KNOWN.find(([pattern]) => pattern.test(said)) ?? [null, 'unknown' as const, UNKNOWN];
  return { kind, message, detail };
}
