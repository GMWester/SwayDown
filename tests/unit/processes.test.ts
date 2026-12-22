import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { runTool, startTool, toolPaths } from '../../apps/desktop/src/main/downloads/processes.ts';

const node = process.execPath;
const temp = () => mkdtempSync(join(tmpdir(), 'sway-process-'));

test('finds the tools of a packaged app and of a run from source', () => {
  assert.deepEqual(toolPaths({ platform: 'win32', arch: 'arm64', resources: 'R', project: null, engine: 'E' }), {
    media: join('R', 'media', 'ffmpeg.exe'),
    downloader: join('R', 'downloader', 'yt-dlp_arm64.exe'),
    engine: 'E',
  });
  assert.deepEqual(toolPaths({ platform: 'darwin', arch: 'x64', resources: 'R', project: 'P', engine: 'E' }), {
    media: join('P', 'build', 'media', 'mac-x64', 'ffmpeg'),
    downloader: join('P', 'build', 'downloader', 'mac-x64', 'yt-dlp_macos'),
    engine: 'E',
  });
  assert.match(
    toolPaths({ platform: 'linux', arch: 'arm64', resources: 'R', project: null, engine: 'E' }).downloader,
    /yt-dlp_linux_aarch64$/,
  );
});

test('gives back what a tool prints, and its complaint when it fails', async () => {
  const good = await runTool(node, ['-e', 'console.log("out"); console.error("note")']);
  assert.deepEqual({ code: good.code, out: good.out.trim(), err: good.err.trim() }, { code: 0, out: 'out', err: 'note' });
  const bad = await runTool(node, ['-e', 'console.error("broken"); process.exit(3)']);
  assert.equal(bad.code, 3);
  assert.equal(bad.err.trim(), 'broken');
});

test('a tool that is not there is a failure, not a crash', async () => {
  const result = await runTool(join(temp(), 'missing'), []);
  assert.notEqual(result.code, 0);
  assert.match(result.err, /ENOENT/);
});

test('reads lines as they come, even when they arrive in pieces', async () => {
  const lines: string[] = [];
  const script = 'process.stdout.write("on"); setTimeout(() => process.stdout.write("e\\ntwo\\nthr"), 40); setTimeout(() => process.stdout.write("ee"), 80)';
  await startTool(node, ['-e', script], { onLine: (line) => lines.push(line) }).done;
  assert.deepEqual(lines, ['one', 'two', 'three']);
});

test('stopping a tool also stops what it started', async () => {
  const folder = temp();
  const beat = join(folder, 'beat');
  const child = `setInterval(() => require('fs').writeFileSync(${JSON.stringify(beat)}, String(Date.now())), 20)`;
  const parent = `require('child_process').spawn(process.execPath, ['-e', ${JSON.stringify(child)}], { stdio: 'ignore' }); setInterval(() => {}, 1000)`;
  const tool = startTool(node, ['-e', parent]);
  while (!existsSync(beat)) await new Promise((done) => setTimeout(done, 20));
  await tool.stop();
  await new Promise((done) => setTimeout(done, 80));
  const last = readFileSync(beat, 'utf8');
  await new Promise((done) => setTimeout(done, 200));
  assert.equal(readFileSync(beat, 'utf8'), last, 'the grandchild is gone too');
  assert.equal((await tool.done).stopped, true);
  writeFileSync(beat, '');
});
