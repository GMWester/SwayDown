// The programs for downloads: Python with the downloader, the JavaScript engine and the small ffmpeg.

import assert from 'node:assert/strict';
import { html, PACKAGE, phoneTest, shell, until } from './harness.ts';

phoneTest('they run on the phone and find each other', async (phone) => {
  await shell(`am start -n ${PACKAGE}/io.github.gmwester.swaydown.DetailsActivity`);
  // What they say is right below this button. The first time they are unpacked as well.
  await phone.tapText('Copy details');
  const said = await until(async () => /^Downloads: (?!Not known).*$/m.exec(await phone.screen())?.[0], 'the programs to introduce themselves', 60_000);
  assert.match(said, /^Downloads: yt-dlp [\d.]+, Python 3\.14\.\d+, ffmpeg [\d.]+, quickjs-ng-[\d.]+ \([\d.]+ s\)$/);
  console.log(said);
}, { site: () => html('<h1>Start</h1>') });
