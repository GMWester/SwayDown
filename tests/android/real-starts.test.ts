import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { startInternet } from '../stand-in/internet.ts';
import { html, PACKAGE, pause, shell } from './harness.ts';
import { adb, proof } from './phone.ts';

test('many starts', { timeout: 16 * 60_000 }, async () => {
  const asked: { at: number }[] = [];
  const internet = await startInternet(({ url }) => {
    if (url.hostname === 'm.youtube.com' && url.pathname === '/') asked.push({ at: Date.now() });
    return html('<h1>Start</h1>');
  }, [], proof());
  await adb('reverse', 'tcp:8443', `tcp:${internet.port}`);
  execFileSync('bash', ['-c', `printf 'args:\\n  - --foreground\\nprefs:\\n  network.dns.forceResolve: 127.0.0.1\\n  network.socket.forcePort: "443=8443"\\n  security.enterprise_roots.enabled: true\\n' > /tmp/c.yaml && adb push /tmp/c.yaml /data/local/tmp/${PACKAGE}-geckoview-config.yaml`]);
  const open = () => shell(`am start -n ${PACKAGE}/io.github.gmwester.swaydown.MainActivity`);
  const end = Date.now() + 14 * 60_000;
  for (let i = 0; i < 60 && Date.now() < end; i += 1) {
    // Freshly installed, as before or again; left alone or interrupted at some moment.
    const fresh = i % 2 === 0;
    const interrupted = i % 3 === 2;
    await shell(`am force-stop ${PACKAGE}; ${fresh ? `pm clear ${PACKAGE};` : `rm -f /data/data/${PACKAGE}/files/diary.txt;`} am set-debug-app --persistent ${PACKAGE}; logcat -c`);
    asked.length = 0;
    const started = Date.now();
    await open();
    if (interrupted) {
      await pause((i * 137) % 900);
      await shell('input keyevent KEYCODE_HOME');
      await pause(300);
      await open();
    }
    while (!asked.length && Date.now() - started < 34_000) await pause(50);
    const took = asked[0] ? asked[0].at - started : -1;
    console.log(`START ${i} ${fresh ? 'fresh' : 'again'} ${interrupted ? 'interrupted' : ''} ${took} ms`);
    if (took < 0 || took > 6000) {
      console.log((await shell(`cat /data/data/${PACKAGE}/files/diary.txt`)).trim());
      console.log((await shell('logcat -d')).split('\n').filter((line) => /Gecko|WebExtension|swaydown.*(died|Kill)/.test(line) && !/HardwareCodec|libsLoaded|RemoteAgent/.test(line)).slice(0, 60).join('\n'));
    }
    await pause(600);
  }
  internet.stop();
});
