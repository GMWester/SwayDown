// Puts the ready-to-run downloader (yt-dlp) for one target into build/downloader/<target>/.
//
//   node tools/fetch-downloader.mjs <target>

import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { downloaderArchive } from '../apps/desktop/src/main/downloads/processes.ts';
import { unzip } from '../apps/desktop/src/main/downloads/unzip.ts';

const VERSION = '2026.12.12';
const SYSTEMS = { win: 'win32', mac: 'darwin', linux: 'linux' };

const target = process.argv[2] ?? '';
const [system, arch] = target.split('-');
if (!SYSTEMS[system] || !['x64', 'arm64'].includes(arch)) throw new Error('Name a target, such as win-x64 or mac-arm64');
const file = downloaderArchive(SYSTEMS[system], arch);

const release = `https://github.com/yt-dlp/yt-dlp/releases/download/${VERSION}`;
const source = `https://raw.githubusercontent.com/yt-dlp/yt-dlp/${VERSION}`;
const cache = join('build', 'downloader-work', VERSION);
await mkdir(cache, { recursive: true });

const sums = (await get(release, 'SHA2-256SUMS')).toString();
const expected = sums.split('\n').map((line) => line.trim().split(/\s+/)).find(([, name]) => name === file)?.[0];
if (!expected) throw new Error(`${file} is not in the release's checksum list`);
const archive = await get(release, file);
if (createHash('sha256').update(archive).digest('hex') !== expected) {
  await rm(join(cache, file), { force: true });
  throw new Error(`${file} does not match its checksum`);
}

const out = join('build', 'downloader', target);
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await unzip(join(cache, file), out);
await writeFile(join(out, 'version.txt'), `${VERSION}\n`);
await writeFile(join(out, 'LICENSE.yt-dlp.txt'), await get(source, 'LICENSE'));
await writeFile(join(out, 'LICENSE.yt-dlp-parts.txt'), await get(source, 'THIRD_PARTY_LICENSES.txt'));
console.log(`${out} (${VERSION})`);

async function get(from, name) {
  const path = join(cache, name);
  if (existsSync(path)) return readFile(path);
  const response = await fetch(`${from}/${name}`);
  if (!response.ok) throw new Error(`${name}: ${response.status}`);
  const body = Buffer.from(await response.arrayBuffer());
  // Several targets may be fetched at once, and two of them share a file.
  await writeFile(`${path}.${process.pid}`, body);
  await rename(`${path}.${process.pid}`, path);
  return body;
}
