// Builds SwayDown's part beside the page into the Android app's assets.

import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const out = join(root, 'apps/android/app/src/main/assets/extensions/swaydown');
rmSync(out, { recursive: true, force: true });

const common = {
  absWorkingDir: root,
  outdir: out,
  bundle: true,
  minify: true,
  legalComments: 'none',
  logLevel: 'warning',
  platform: 'browser',
  target: 'firefox162',
  format: 'iife',
  write: false,
};
const pages = await build({
  ...common,
  entryPoints: {
    background: 'apps/android/extension/background.ts',
    page: 'apps/android/extension/page.ts',
    'download-buttons': 'apps/android/extension/download-buttons.ts',
    feeds: 'apps/android/extension/feeds.ts',
    'clean-share': 'packages/page/src/main-world/clean-share.ts',
    'keep-playing': 'packages/page/src/main-world/keep-playing.ts',
    layers: 'packages/page/src/main-world/layers.ts',
    'layers-look': 'packages/page/src/layers.css',
    media: 'packages/page/src/main-world/media.ts',
    'no-open-app': 'packages/page/src/main-world/no-open-app.ts',
    'off-screen': 'packages/page/src/main-world/off-screen.ts',
    'subscriptions-in-bar': 'packages/page/src/main-world/subscriptions-in-bar.ts',
    'no-subscriptions-in-bar': 'packages/page/src/main-world/no-subscriptions-in-bar.ts',
    'no-shorts-in-bar': 'packages/page/src/no-shorts-in-bar.css',
  },
});
// SwayDown's own window for downloads.
const window = await build({
  ...common,
  entryPoints: { window: 'apps/android/extension/window.tsx' },
  jsx: 'automatic',
  jsxImportSource: 'preact',
  define: { 'process.env.NODE_ENV': '"production"' },
  loader: { '.woff2': 'file' },
  assetNames: '[name]',
});
const outputFiles = [
  ...pages.outputFiles,
  ...window.outputFiles,
  { path: join(out, 'window.html'), contents: readFileSync(join(root, 'apps/android/extension/window.html')) },
];

const manifest = JSON.parse(readFileSync(join(root, 'apps/android/extension/manifest.json'), 'utf8'));
// The engine takes a new version of it only when the version number is another one.
const made = createHash('sha256').update(JSON.stringify(manifest));
for (const { path, contents } of outputFiles) made.update(path.slice(out.length)).update(contents);
manifest.version = `1.${made.digest().readUInt32BE() % 1_000_000_000}`;

mkdirSync(out, { recursive: true });
for (const { path, contents } of outputFiles) writeFileSync(path, contents);
writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest, null, 2));
