// Puts the programs for downloads into the Android app: Python with the downloader it runs, the JavaScript
// engine the downloader asks for, and the small ffmpeg.
//
//   node tools/android/programs.mjs                  for both kinds of processor
//   node tools/android/programs.mjs x86_64           for one
//
// Android runs programs from nowhere but the folder with an app's libraries, and puts there only what is
// called lib….so. So that is what they are called. Everything else goes along as assets.
//
// Needs Android's toolkit for programs, the NDK: in ANDROID_NDK_HOME, or the newest one in ANDROID_HOME.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const PYTHON = '3.14.8-0';
const JAVASCRIPT = '0.12.1';
const CERTIFICATES = '2026.11.20';
const DOWNLOADER = '2026.12.12';

const PARTS = {
  'python-arm64-v8a.zip': [maven('arm64-v8a'), '13e1b17b2bd52983e13bf830a47317109f51a00ed23ecd91e8bc7d007c3f9033'],
  'python-x86_64.zip': [maven('x86_64'), '1708385fd325d69efd95b97c2c0006840d2f6a756426e6c20b0dd6fa1bdcfe0f'],
  'python.zip': [maven('stdlib'), 'ee75692740405f62f4d0ca54e3838d17cf663b76d7f617edaf392d7f0afe1faf'],
  'javascript.tgz': [`https://github.com/quickjs-ng/quickjs/archive/refs/tags/v${JAVASCRIPT}.tar.gz`, 'c2c54b76ca2f52ffea49658a61c5111449cfe0f94e62510bd3bd7a12e2e18884'],
  'certificates.whl': [
    `https://files.pythonhosted.org/packages/6d/39/5eec3296860b94ac20bb8ed807725b88f6adfab3f343df592afd975f5f86/certifi-${CERTIFICATES}-py3-none-any.whl`,
    '7422df25243767b9877031a2248cb14d09ddac9beee846f4cef3d5c9191d488f',
  ],
  'yt-dlp': [`https://github.com/yt-dlp/yt-dlp/releases/download/${DOWNLOADER}/yt-dlp`, '64dc23fcd1838b1c085d20b4e60c63add7d8847f93348f58f28dc91ddf9a07cf'],
};
/** Parts of Python that only its own tests or its database need. */
const UNUSED = /^(xx|_xx|_test|_sqlite3|_zstd|_lsprof|_remote_debugging)/;

/** The newest phones may have memory in pages of 16 KB. */
const PAGES = ['-Wl,-z,max-page-size=16384'];

const KINDS = { 'arm64-v8a': { cpu: 'aarch64', media: 'android-arm64' }, x86_64: { cpu: 'x86_64', media: 'android-x64' } };

const root = resolve(import.meta.dirname, '../..');
const chosen = process.argv.slice(2);
for (const kind of chosen) if (!KINDS[kind]) throw new Error(`Name a processor: ${Object.keys(KINDS).join(' or ')}`);
const app = join(root, 'apps/android/app/src/main');

// Made once for each version of what they are made of.
const recipe = createHash('sha256');
for (const file of ['tools/android/programs.mjs', 'tools/android/python.c', 'tools/media/build.sh']) recipe.update(readFileSync(join(root, file)));
const made = join(root, 'build/android-programs', recipe.digest('hex').slice(0, 16));
const cache = join(root, 'build/android-programs/parts');
mkdirSync(cache, { recursive: true });

for (const kind of chosen.length ? chosen : Object.keys(KINDS)) {
  const from = join(made, kind);
  if (!existsSync(from)) await build(kind, from);
  const to = join(app, 'jniLibs', kind);
  rmSync(to, { recursive: true, force: true });
  cpSync(from, to, { recursive: true });
  const names = readdirSync(to);
  console.log(`${kind}: ${names.length} files, ${(names.reduce((sum, name) => sum + readFileSync(join(to, name)).length, 0) / 1e6).toFixed(1)} MB`);
}
const shared = join(made, 'shared');
if (!existsSync(shared)) await gather(shared);
rmSync(join(app, 'assets/programs'), { recursive: true, force: true });
cpSync(shared, join(app, 'assets/programs'), { recursive: true });

/** The programs and libraries for one kind of processor. */
async function build(kind, to) {
  const { cpu, media } = KINDS[kind];
  const next = `${to}.next`;
  rmSync(next, { recursive: true, force: true });
  mkdirSync(next, { recursive: true });
  const [clang, strip] = compiler(cpu);

  const python = await unpacked(`python-${kind}.zip`);
  for (const name of readdirSync(join(python, 'jniLibs', kind))) if (!name.startsWith('libsqlite3')) cpSync(join(python, 'jniLibs', kind, name), join(next, name));
  // Python looks for them under their own names, and the app leads it from there to here.
  for (const name of readdirSync(join(python, 'lib-dynload', kind))) if (!UNUSED.test(name)) cpSync(join(python, 'lib-dynload', kind, name), join(next, `libpy.${name.split('.')[0]}.so`));
  execFileSync(clang, [...PAGES, '-O2', '-Wall', '-Wextra', '-Werror', '-s', '-o', join(next, 'libpython-run.so'), join(root, 'tools/android/python.c'), join(next, 'libpython3.14.so')], { stdio: 'inherit' });

  const source = await unpacked('javascript.tgz');
  const files = ['qjs', 'quickjs', 'quickjs-libc', 'libregexp', 'libunicode', 'dtoa', 'gen/repl', 'gen/standalone'].map((name) => join(source, `${name}.c`));
  execFileSync(clang, [...PAGES, '-O2', '-w', '-s', '-fwrapv', '-D_GNU_SOURCE', '-DQUICKJS_NG_BUILD', `-I${source}`, '-o', join(next, 'libqjs.so'), ...files, '-lm'], { stdio: 'inherit' });

  execFileSync(join(root, 'tools/media/build.sh'), [media], { stdio: 'inherit', env: { ...process.env, ANDROID_NDK_HOME: toolkit() } });
  cpSync(join(root, 'build/media', media, 'ffmpeg'), join(next, 'libffmpeg.so'));

  for (const name of readdirSync(next)) execFileSync(strip, ['--strip-unneeded', join(next, name)]);
  renameSync(next, to);
}

/** What is the same for every phone. */
async function gather(to) {
  const next = `${to}.next`;
  rmSync(next, { recursive: true, force: true });
  mkdirSync(next, { recursive: true });
  cpSync(await part('python.zip'), join(next, 'python.zip'));
  cpSync(await part('yt-dlp'), join(next, 'yt-dlp'));
  cpSync(join(await unpacked('certificates.whl'), 'certifi/cacert.pem'), join(next, 'certificates.pem'));
  writeFileSync(join(next, 'versions.json'), `${JSON.stringify({ downloader: DOWNLOADER, python: PYTHON.replace(/-.*/, ''), javascript: JAVASCRIPT }, null, 2)}\n`);
  renameSync(next, to);
}

/** From Google's mirror of Maven Central, which itself turns away machines that share an address with many others. */
function maven(what) {
  return `https://maven-central.storage-download.googleapis.com/maven2/com/chaquo/python/target/${PYTHON}/target-${PYTHON}-${what}.zip`;
}

async function part(name) {
  const [address, sum] = PARTS[name];
  const path = join(cache, `${sum.slice(0, 12)}-${name}`);
  if (existsSync(path)) return path;
  const body = await get(address);
  const found = createHash('sha256').update(body).digest('hex');
  if (found !== sum) throw new Error(`${name} is not what it should be: ${found}`);
  writeFileSync(`${path}.next`, body);
  renameSync(`${path}.next`, path);
  return path;
}

async function get(address, tries = 4) {
  const response = await fetch(address).catch((error) => ({ ok: false, status: String(error) }));
  if (response.ok) return Buffer.from(await response.arrayBuffer());
  if (tries <= 1) throw new Error(`${address}: ${response.status}`);
  await new Promise((done) => setTimeout(done, 15_000));
  return get(address, tries - 1);
}

async function unpacked(name) {
  const archive = await part(name);
  const to = `${archive}.d`;
  if (existsSync(to)) return to;
  rmSync(`${to}.next`, { recursive: true, force: true });
  mkdirSync(`${to}.next`);
  if (name.endsWith('.tgz')) execFileSync('tar', ['-xzf', archive, '-C', `${to}.next`, '--strip-components=1']);
  else execFileSync('unzip', ['-q', archive, '-d', `${to}.next`]);
  renameSync(`${to}.next`, to);
  return to;
}

function toolkit() {
  const { ANDROID_NDK_HOME: own, ANDROID_HOME: sdk = '' } = process.env;
  if (own) return own;
  const all = join(sdk, 'ndk');
  const newest = existsSync(all) && readdirSync(all).sort((a, b) => parseInt(b) - parseInt(a))[0];
  if (!newest) throw new Error("Android's NDK is missing: set ANDROID_NDK_HOME, or run sdkmanager \"ndk;29.0.14206865\"");
  return join(all, newest);
}

function compiler(cpu) {
  const prebuilt = join(toolkit(), 'toolchains/llvm/prebuilt');
  const bin = join(prebuilt, readdirSync(prebuilt)[0], 'bin');
  // The oldest Android that SwayDown runs on is 8, which programs know as 26.
  return [join(bin, `${cpu}-linux-android26-clang`), join(bin, 'llvm-strip')];
}
