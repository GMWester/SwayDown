// Runs the app tests. Every file gets a screen of its own where that is possible (Linux
// without a display), so they can run side by side without sharing a clipboard or focus.

import { spawn } from 'node:child_process';
import { globSync } from 'node:fs';

const chosen = process.argv.slice(2);
const files = globSync('tests/app/**/*.test.ts').filter((file) => !chosen.length || chosen.some((name) => file.includes(name)));
const virtual = process.platform === 'linux' && !process.env.DISPLAY;
const together = virtual ? 3 : 1;

let failed = 0;
const waiting = [...files];
async function worker() {
  for (let file = waiting.shift(); file; file = waiting.shift()) {
    const node = [process.execPath, '--test', '--test-reporter=spec', file];
    const [command, ...args] = virtual ? ['xvfb-run', '-a', '-s', '-screen 0 1600x1000x24', ...node] : node;
    const started = Date.now();
    const { code, output } = await new Promise((done) => {
      const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'], timeout: 120_000 });
      let output = '';
      child.stdout.on('data', (data) => (output += data));
      child.stderr.on('data', (data) => (output += data));
      child.on('close', (code) => done({ code, output }));
    });
    if (code) failed += 1;
    console.log(`\n${code ? 'FAILED' : 'passed'}  ${file}  (${((Date.now() - started) / 1000).toFixed(1)}s)`);
    console.log(output.split('\n').filter((line) => code || /^\s*(✔|﹣)/.test(line)).join('\n'));
  }
}
await Promise.all(Array.from({ length: together }, worker));
console.log(`\n${files.length - failed} of ${files.length} test files passed`);
process.exit(failed || !files.length ? 1 : 0);
