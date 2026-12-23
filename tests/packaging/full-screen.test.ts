// Fills the screen of a real Windows or Mac, takes a picture, and looks at the edges.
//
//   SWAYDOWN_APP=<program>

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { before, test } from 'node:test';
import { clearDesktop, click, photographScreen, showsTestPage, strangeEdges } from './picture.ts';

const program = process.env['SWAYDOWN_APP'];
const pictures = resolve('screens');

async function until(check: () => boolean, what: string, timeout = 60_000): Promise<void> {
  const end = Date.now() + timeout;
  while (!check()) {
    if (Date.now() > end) throw new Error(`Gave up waiting for ${what}`);
    await new Promise((done) => setTimeout(done, 100));
  }
}

/** The log is the only place where anybody can look at it. */
const show = (file: string) => console.log(`${file}.jpg ${readFileSync(`${file}.jpg`).toString('base64')}`);

const newWindows = Boolean(process.env['CI']) && process.platform === 'win32';

before(() => {
  if (program && newWindows) console.log('Cleared away:', clearDesktop() || 'nothing');
});

for (const scale of process.platform === 'win32' ? ['1', '1.5'] : ['']) {
  test(`full screen is really full${scale && `, with the screen at ${Number(scale) * 100} %`}`, { skip: !program, timeout: 240_000 }, async () => {
    const work = mkdtempSync(join(tmpdir(), 'sway-full-'));
    mkdirSync(pictures, { recursive: true });
    const app = spawn(program!, scale ? [`--force-device-scale-factor=${scale}`] : [], {
      env: { ...process.env, SWAYDOWN_DATA: join(work, 'data'), SWAYDOWN_SELF_TEST: join(work, 'report.json'), SWAYDOWN_FULL_SCREEN_TEST: work },
      stdio: 'inherit',
    });
    const problems: string[] = [];
    try {
      await until(() => existsSync(join(work, 'window.ready')), 'the window');
      // Windows keeps its taskbar above a window nobody uses. Whoever fills the screen does use it.
      if (process.platform === 'win32') click();
      writeFileSync(join(work, 'window.done'), '');
      for (const what of ['video', 'page']) {
        await until(() => existsSync(join(work, `${what}.ready`)), `the ${what} to fill the screen`);
        const file = join(pictures, `${what}${scale}.png`);
        let picture = photographScreen(file);
        // Such a Windows may put a notice of its own in front at any moment.
        if (!showsTestPage(picture) && newWindows) {
          show(file);
          console.log('Cleared away, once more:', clearDesktop() || 'nothing');
          click();
          picture = photographScreen(file);
        }
        // A slow Mac may still be sliding into full screen.
        for (let tries = 0; process.platform === 'darwin' && strangeEdges(picture).length && tries < 4; tries += 1) {
          await new Promise((done) => setTimeout(done, 2000));
          picture = photographScreen(file);
        }
        show(file);
        if (!showsTestPage(picture)) problems.push(`${what}: the test page is not on the screen, but ${picture.at(picture.width >> 1, picture.height >> 1).join(' ')}`);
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
