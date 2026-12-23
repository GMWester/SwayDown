// Puts uBlock Origin into the Android app, exactly as its makers publish it for Firefox.
//
//   node tools/fetch-ublock.mjs
//
// For a newer one, change the version and the checksum, and run the phone tests.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { buffer } from 'node:stream/consumers';
import { promisify } from 'node:util';
import yauzl from 'yauzl';

const VERSION = '1.78.0';
const SHA256 = '47351e2b1a14e7843153a2b8a7dc16d58b9152348abbf81562b631c818d06c2d';

const root = resolve(import.meta.dirname, '..');
const kept = join(root, 'build', 'ublock', `${VERSION}.xpi`);
const out = join(root, 'apps/android/app/src/main/assets/extensions/ublock');
const checksum = (data) => createHash('sha256').update(data).digest('hex');

if (!existsSync(kept)) {
  const answer = await fetch(`https://github.com/gorhill/uBlock/releases/download/${VERSION}/uBlock0_${VERSION}.firefox.signed.xpi`);
  if (!answer.ok) throw new Error(`Could not fetch uBlock Origin: ${answer.status}`);
  mkdirSync(dirname(kept), { recursive: true });
  writeFileSync(kept, Buffer.from(await answer.arrayBuffer()));
}
const archive = readFileSync(kept);
if (checksum(archive) !== SHA256) {
  rmSync(kept);
  throw new Error(`This is not the uBlock Origin that was checked: ${checksum(archive)}`);
}

rmSync(out, { recursive: true, force: true });
const zip = await promisify(yauzl.fromBuffer)(archive, { lazyEntries: true });
const open = promisify(zip.openReadStream.bind(zip));
let files = 0;
await new Promise((done, failed) => {
  zip.on('entry', async (entry) => {
    try {
      if (!entry.fileName.endsWith('/')) {
        // The library refuses names that lead out of the folder.
        const file = join(out, entry.fileName);
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, await buffer(await open(entry)));
        files += 1;
      }
      zip.readEntry();
    } catch (error) {
      failed(error);
    }
  });
  zip.on('end', done);
  zip.on('error', failed);
  zip.readEntry();
});
console.log(`uBlock Origin ${VERSION}, ${files} files`);
