// Fills the screen of a real Windows or Mac, takes a picture, and looks at the edges.
//
//   SWAYDOWN_APP=<program>

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { photographScreen, showsTestPage, strangeEdges } from './picture.ts';

const program = process.env['SWAYDOWN_APP'];
const pictures = resolve('screens');

async function until(check: () => boolean, what: string, timeout = 40_000): Promise<void> {
  const end = Date.now() + timeout;
  while (!check()) {
    if (Date.now() > end) throw new Error(`Gave up waiting for ${what}`);
    await new Promise((done) => setTimeout(done, 100));
  }
}

for (const scale of process.platform === 'win32' ? ['1', '1.5'] : ['']) {
  test(`full screen is really full${scale && `, with the screen at ${Number(scale) * 100} %`}`, { skip: !program, timeout: 110_000 }, async () => {
    const work = mkdtempSync(join(tmpdir(), 'sway-full-'));
    mkdirSync(pictures, { recursive: true });
    const app = spawn(program!, scale ? [`--force-device-scale-factor=${scale}`] : [], {
      env: { ...process.env, SWAYDOWN_DATA: join(work, 'data'), SWAYDOWN_SELF_TEST: join(work, 'report.json'), SWAYDOWN_FULL_SCREEN_TEST: work },
      stdio: 'inherit',
    });
    const problems: string[] = [];
    try {
      for (const what of ['video', 'page']) {
        await until(() => existsSync(join(work, `${what}.ready`)), `the ${what} to fill the screen`);
        const file = join(pictures, `${what}${scale}.png`);
        const picture = photographScreen(file);
        if (!showsTestPage(picture)) problems.push(`${what}: the test page is not on the screen, but ${picture.at(picture.width >> 1, picture.height >> 1).join(' ')}`);
        // One colour takes next to no room, so the log can hold the picture itself.
        const content = readFileSync(file);
        if (content.length < 60_000) console.log(`${file} ${content.toString('base64')}`);
        console.log(what, scale, `${picture.width}x${picture.height}`, readFileSync(join(work, `${what}.ready`), 'utf8'), strangeEdges(picture));
        problems.push(...strangeEdges(picture).map((edge) => `${what}: ${edge}`));
        writeFileSync(join(work, `${what}.done`), '');
      }
      await until(() => app.exitCode !== null, 'it to quit');
    } finally {
      app.kill();
    }
    assert.deepEqual(problems, []);
  });
}
