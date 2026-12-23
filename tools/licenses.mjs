// Collects the licences of everything that was packed into the app, from what the packer says it
// used. So the list is right even after a dependency brings in another one.

import { globSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** `metafiles` come from esbuild, one for each part of the app. */
export function writeLicenses(metafiles, file) {
  const folders = new Set();
  for (const { inputs } of metafiles) {
    for (const input of Object.keys(inputs)) {
      const [, folder] = /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(input) ?? [];
      if (folder) folders.add(folder);
    }
  }
  const parts = [...folders].map((folder) => {
    const { name, version, license, homepage, repository } = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'));
    const [text] = globSync(join(folder, '{LICENSE,LICENCE,COPYING,license}*'));
    if (!text) throw new Error(`${name} has no licence file. Find out what it is under before it goes into the app.`);
    const address = homepage ?? (typeof repository === 'string' ? repository : repository?.url) ?? '';
    return { name, title: `${name} ${version} (${license})`, address, text: readFileSync(text, 'utf8').trim() };
  });
  parts.sort((a, b) => a.name.localeCompare(b.name));
  const line = '='.repeat(80);
  writeFileSync(
    file,
    `These parts are packed into SwayDown itself. NOTICE.txt lists the programs and lists that come with it.\n\n${parts
      .map(({ title, address, text }) => `${line}\n${title}\n${address}\n${line}\n\n${text}\n`)
      .join('\n')}`,
  );
  return parts.map(({ title }) => title);
}
