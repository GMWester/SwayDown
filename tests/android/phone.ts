// The phone the tests run on, real or virtual, through Android's own tools.

import { execFile, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import type { Proof } from '../stand-in/internet.ts';

const root = resolve(import.meta.dirname, '../..');
/** The file with the real app, to try that one instead of the test app. */
const REAL = process.env['PHONE_REAL_APP'];
export const PACKAGE = REAL ? 'io.github.gmwester.swaydown' : 'io.github.gmwester.swaydown.test';

/** A virtual phone without help from the processor is many times slower. */
export const patience = Number(process.env['PHONE_PATIENCE'] ?? 1);

const run = promisify(execFile);

export async function adb(...args: string[]): Promise<string> {
  const { stdout } = await run('adb', args, { encoding: 'utf8', maxBuffer: 64_000_000, timeout: 60_000 * patience });
  return stdout.replaceAll('\r\n', '\n');
}

export async function shell(command: string): Promise<string> {
  try {
    return await adb('shell', command);
  } catch (problem) {
    // A virtual phone sometimes forgets that it has given these commands all rights.
    if (!/Permission denied/.test(String(problem))) throw problem;
    await adb('root').catch(() => {});
    await adb('wait-for-device');
    return adb('shell', command);
  }
}

/** What is on the display, as a PNG. */
export async function photo(): Promise<Buffer> {
  const { stdout } = await run('adb', ['exec-out', 'screencap', '-p'], { encoding: 'buffer', maxBuffer: 64_000_000, timeout: 60_000 * patience });
  return stdout;
}

const kept = join(root, 'build/phone-tests');
const file = (name: string) => join(kept, name);

/** The stand-in internet's names. The engine checks them as it does for everybody. */
const NAMES = [
  ...['youtube.com', 'google.com', 'ytimg.com', 'googlevideo.com', 'doubleclick.net', 'g.doubleclick.net', 'mozilla.org', 'mozilla.net', 'services.mozilla.com', 'settings.services.mozilla.com', 'example.com', 'github.io'].flatMap((name) => [name, `*.${name}`]),
  'youtu.be',
];

/** What the stand-in internet proves itself with. The phone trusts it once it is prepared. */
export function proof(): Proof {
  if (!existsSync(file('server.pem'))) {
    mkdirSync(kept, { recursive: true });
    const openssl = (...args: string[]) => execFileSync('openssl', args, { cwd: kept, stdio: 'ignore' });
    const key = ['-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes'];
    openssl('req', '-x509', ...key, '-days', '300', '-subj', '/CN=SwayDown tests', '-addext', 'keyUsage=critical,keyCertSign', '-keyout', 'issuer.key', '-out', 'issuer.pem');
    openssl('req', ...key, '-subj', '/CN=stand-in', '-keyout', 'server.key', '-out', 'server.csr');
    writeFileSync(file('names.txt'), `subjectAltName=${NAMES.map((name) => `DNS:${name}`).join(',')}\nextendedKeyUsage=serverAuth\n`);
    openssl('x509', '-req', '-in', 'server.csr', '-CA', 'issuer.pem', '-CAkey', 'issuer.key', '-days', '200', '-extfile', 'names.txt', '-out', 'server.pem');
  }
  return { key: readFileSync(file('server.key')), cert: readFileSync(file('server.pem')) };
}

/** Puts the app on the phone and lets the phone trust the stand-in internet. */
export async function prepare(): Promise<void> {
  await adb('root').catch(() => {});
  await adb('wait-for-device');
  proof();
  const hash = execFileSync('openssl', ['x509', '-in', file('issuer.pem'), '-noout', '-subject_hash_old'], { encoding: 'utf8' }).trim();
  const trusted = '/data/misc/user/0/cacerts-added';
  await adb('push', file('issuer.pem'), `/data/local/tmp/${hash}.0`);
  await shell(`mkdir -p ${trusted} && cp /data/local/tmp/${hash}.0 ${trusted}/ && chown -R system:system ${trusted} && chmod 755 ${trusted} && chmod 644 ${trusted}/${hash}.0 && restorecon -R ${trusted}`);

  const processor = (await shell('getprop ro.product.cpu.abi')).trim();
  const app = REAL ? resolve(REAL) : join(root, `apps/android/app/build/outputs/apk/release/app-${processor}-release.apk`);
  // Copying takes longer than anything else, so it is only done for a new build.
  const made = execFileSync('sha256sum', [app], { encoding: 'utf8' }).slice(0, 64);
  const there = await shell(`cat /data/local/tmp/swaydown.sum 2>/dev/null; pm path ${PACKAGE} || true`);
  if (!there.includes(made) || !there.includes('package:')) {
    await run('adb', ['install', '-r', app], { timeout: 180_000 * patience });
    await shell(`echo ${made} > /data/local/tmp/swaydown.sum`);
  }
}
