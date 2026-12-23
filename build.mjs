// Builds the app into dist/.

import { build } from 'esbuild';
import { cp, rm } from 'node:fs/promises';
import { writeLicenses } from './tools/licenses.mjs';

const desktop = 'apps/desktop/src';
const release = process.argv.includes('--release');

const common = {
  bundle: true,
  logLevel: 'warning',
  sourcemap: release ? false : 'linked',
  minify: release,
  // Their licences go into dist/licenses.txt instead.
  legalComments: 'none',
  metafile: true,
  define: { 'process.env.NODE_ENV': release ? '"production"' : '"development"' },
};

await rm('dist', { recursive: true, force: true });
const built = await Promise.all([
  build({
    ...common,
    entryPoints: { main: `${desktop}/main/index.ts`, 'blocking-worker': `${desktop}/main/blocking/worker.ts` },
    outdir: 'dist',
    outExtension: { '.js': '.cjs' },
    platform: 'node',
    target: 'node24',
    format: 'cjs',
    external: ['electron'],
  }),
  // These run in sandboxed pages, where the only thing they may load is electron itself.
  build({
    ...common,
    entryPoints: { youtube: `${desktop}/preload/youtube.ts`, ui: `${desktop}/preload/ui.ts` },
    outdir: 'dist/preload',
    outExtension: { '.js': '.cjs' },
    platform: 'browser',
    target: 'chrome150',
    format: 'cjs',
    external: ['electron'],
  }),
  // These run inside YouTube's page, as one closed piece of code each.
  build({
    ...common,
    entryPoints: {
      'clean-share': 'packages/page/src/main-world/clean-share.ts',
      'keep-playing': 'packages/page/src/main-world/keep-playing.ts',
    },
    outdir: 'dist/page',
    platform: 'browser',
    target: 'chrome150',
    format: 'iife',
    sourcemap: false,
  }),
  build({
    ...common,
    entryPoints: { bar: `${desktop}/ui/bar.tsx`, panel: `${desktop}/ui/panel.tsx` },
    outdir: 'dist/ui',
    platform: 'browser',
    target: 'chrome150',
    format: 'esm',
    jsx: 'automatic',
    jsxImportSource: 'preact',
    loader: { '.woff2': 'file' },
    assetNames: 'files/[name]',
  }),
  ...['bar', 'panel'].map((page) => cp(`${desktop}/ui/${page}.html`, `dist/ui/${page}.html`)),
  cp('apps/desktop/assets/blocking/page-fixes.json', 'dist/page-fixes.json'),
]);
writeLicenses(built.flatMap((one) => one?.metafile ?? []), 'dist/licenses.txt');
