// Runs the tests on the phone that is connected, one file after the other: there is only one display.
//   node tests/android/run.mjs            all of them
//   node tests/android/run.mjs start      single files, in the order they are named

import { spawn, spawnSync } from 'node:child_process';
import { globSync } from 'node:fs';
import { prepare } from './phone.ts';

const chosen = process.argv.slice(2);
const all = globSync('tests/android/*.test.ts').sort();
const files = chosen.length ? [...new Set(chosen.flatMap((name) => all.filter((file) => file.includes(name))))] : all.filter((file) => !/long|real|update/.test(file));

await prepare();
// The connection comes back a moment after the phone was prepared.
let version = '';
for (let tries = 0; !/^\d+$/.test(version) && tries < 60; tries += 1) {
  version = spawnSync('adb', ['shell', 'getprop ro.build.version.sdk'], { encoding: 'utf8' }).stdout.trim();
  if (!version) await new Promise((done) => setTimeout(done, 1000));
}
let failed = 0;
for (const file of files) {
  const started = Date.now();
  const code = await new Promise((done) => {
    // A test that got stuck should not keep the others waiting.
    spawn(process.execPath, ['--test', '--test-force-exit', '--test-reporter=spec', file], { stdio: 'inherit', env: { ...process.env, PHONE_API: version } }).on('close', done);
  });
  if (code) failed += 1;
  console.log(`${code ? 'FAILED' : 'passed'}  ${file}  (${Math.round((Date.now() - started) / 1000)}s)\n`);
}
console.log(`${files.length - failed} of ${files.length} test files passed`);
process.exit(failed || !files.length ? 1 : 0);
