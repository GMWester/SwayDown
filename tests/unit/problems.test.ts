import assert from 'node:assert/strict';
import { test } from 'node:test';
import { explainProblem } from '../../packages/core/src/problems.ts';

const cases: [kind: string, said: string][] = [
  ['needs-account', 'ERROR: [youtube] x: Sign in to confirm your age. This video may be inappropriate for some users. Use --cookies-from-browser or --cookies'],
  ['needs-account', "ERROR: [youtube] x: Private video. Sign in if you've been granted access to this video. Use --cookies"],
  ['needs-account', 'ERROR: [youtube] x: Join this channel to get access to members-only content like this video, and other exclusive perks.'],
  ['needs-account', 'ERROR: [youtube:tab] WL: YouTube said: The playlist does not exist.'],
  ['needs-account', 'ERROR: [youtube:tab] PLx: YouTube said: This playlist is private.'],
  ['robot-check', 'ERROR: [youtube] x: Sign in to confirm you’re not a bot. This helps protect our community. Use --cookies-from-browser or --cookies'],
  ['robot-check', "ERROR: [youtube] x: Sign in to confirm you're not a bot"],
  ['robot-check', 'ERROR: [youtube] x: Video unavailable. YouTube is requiring a captcha challenge before playback'],
  ['robot-check', "ERROR: [youtube] x: Video unavailable. This content isn't available, try again later. The current session has been rate-limited by YouTube for up to an hour."],
  ['upcoming', 'ERROR: [youtube] x: This live event will begin in 3 hours.'],
  ['upcoming', 'ERROR: [youtube] x: Premieres in 12 minutes'],
  ['unavailable', 'ERROR: [youtube] x: Video unavailable. This video has been removed by the uploader'],
  ['unavailable', 'ERROR: [youtube] x: Video unavailable. The uploader has not made this video available in your country'],
  ['unavailable', 'ERROR: [youtube] x: Video unavailable'],
  ['copy-protected', 'ERROR: [youtube] x: This video is DRM protected'],
  ['offline', 'ERROR: [youtube] x: Unable to download API page: [Errno -3] Temporary failure in name resolution (caused by TransportError)'],
  ['offline', "ERROR: Unable to download webpage: <urlopen error [Errno 11001] getaddrinfo failed>"],
  ['offline', 'ERROR: unable to download video data: [Errno 101] Network is unreachable'],
  ['offline', 'ERROR: [download] Got error: The read operation timed out. Giving up after 10 retries'],
  // Windows says these in the person's own language, but always with the number.
  ['offline', 'ERROR: Unable to download API page: [WinError 10061] No connection could be made because the target machine actively refused it (caused by TransportError)'],
  ['offline', 'ERROR: [WinError 10060] Ein Verbindungsversuch ist fehlgeschlagen'],
  ['offline', 'ERROR: unable to download video data: [WinError 10054] An existing connection was forcibly closed by the remote host'],
  ['folder', "ERROR: unable to open for writing: [WinError 5] Zugriff verweigert: 'E:\\\\x.part'"],
  ['disk-full', 'ERROR: unable to write data: [Errno 28] No space left on device'],
  ['disk-full', 'OSError: [WinError 112] There is not enough space on the disk'],
  ['folder', "ERROR: unable to open for writing: [Errno 13] Permission denied: '/media/x/video.part'"],
  ['folder', "EROFS: read-only file system, open '/media/x'"],
  ['outdated', 'ERROR: unable to download video data: HTTP Error 403: Forbidden'],
  ['outdated', 'ERROR: [youtube] x: Requested format is not available. Use --list-formats for a list of available formats'],
  ['outdated', 'ERROR: [youtube] x: Failed to extract any player response; please report this issue'],
  ['unknown', 'Traceback (most recent call last): something nobody has seen'],
  ['unknown', ''],
];

for (const [kind, said] of cases) {
  test(`${kind}: ${said.slice(0, 90) || '(nothing)'}`, () => {
    const problem = explainProblem(said);
    assert.equal(problem.kind, kind);
    assert.ok(problem.message.length > 10);
    assert.doesNotMatch(problem.message, /ERROR|cookies|yt-dlp|--|\[youtube\]/, 'in words for people, not for programmers');
  });
}

test('keeps what was said, for somebody who wants to look into it', () => {
  assert.match(explainProblem('WARNING: hm\nERROR: [youtube] x: Private video').detail, /Private video/);
});

test('says which kind of account it takes', () => {
  assert.match(explainProblem('Sign in to confirm your age').message, /old enough|age/i);
  assert.match(explainProblem('Private video').message, /private/i);
  assert.match(explainProblem('members-only content').message, /members/i);
  assert.match(explainProblem('not made this video available in your country').message, /country/i);
});
