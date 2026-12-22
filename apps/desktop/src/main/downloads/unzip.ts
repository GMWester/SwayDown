// Unpacks a zip file with its permissions and links, which the downloader needs to run.

import { createWriteStream } from 'node:fs';
import { mkdir, symlink } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import { text } from 'node:stream/consumers';
import { pipeline } from 'node:stream/promises';
import { openPromise } from 'yauzl';

const KIND = 0o170000;
const FOLDER = 0o040000;
const LINK = 0o120000;

export async function unzip(archive: string, folder: string): Promise<void> {
  const root = resolve(folder);
  const inside = (path: string) => {
    if (path !== root && !path.startsWith(root + sep)) throw new Error(`The archive reaches outside its folder: ${path}`);
    return path;
  };
  await mkdir(root, { recursive: true });

  const zip = await openPromise(archive);
  try {
    for await (const entry of zip.eachEntry()) {
      const mode = entry.externalFileAttributes >>> 16;
      const path = inside(resolve(root, entry.fileName));
      if (entry.fileName.endsWith('/') || (mode & KIND) === FOLDER) {
        await mkdir(path, { recursive: true });
        continue;
      }
      await mkdir(dirname(path), { recursive: true });
      const content = await zip.openReadStreamPromise(entry);
      if ((mode & KIND) === LINK) {
        const target = await text(content);
        inside(resolve(dirname(path), target));
        await symlink(target, path);
      } else {
        await pipeline(content, createWriteStream(path, { mode: mode & 0o777 || 0o644 }));
      }
    }
  } finally {
    zip.close();
  }
}
