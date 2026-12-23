// Runs the tests on the phone that is connected, one file after the other: there is only one display.
//   node tests/android/run.mjs            all of them
//   node tests/android/run.mjs start      single files

import { spawn } from 'node:child_process';
import { globSync } from 'node:fs';
import { prepare } from './phone.ts';

const chosen = process.argv.slice(2);
const files = globSync('tests/android/*.test.ts')
  .filter((file) => (chosen.length ? chosen.some((name) => file.includes(name)) : !/long|real/.test(file)))
  .sort();

await prepare();
let failed = 0;
for (const file of files) {
  const started = Date.now();
  const code = await new Promise((done) => {
    // A test that got stuck should not keep the others waiting.
    spawn(process.execPath, ['--test', '--test-force-exit', '--test-reporter=spec', file], { stdio: 'inherit' }).on('close', done);
  });
  if (code) failed += 1;
  console.log(`${code ? 'FAILED' : 'passed'}  ${file}  (${Math.round((Date.now() - started) / 1000)}s)\n`);
}
console.log(`${files.length - failed} of ${files.length} test files passed`);
process.exit(failed || !files.length ? 1 : 0);
