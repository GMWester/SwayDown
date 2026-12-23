// Turns a packaged app into its portable version: one folder that holds the app and, once it
// has run, everything the app saves.
//
//   node tools/make-portable.mjs <target>       after electron-builder has packaged that target

import { execFileSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

/** Starts the portable Linux version. */
const LAUNCHER = `#!/bin/sh
# Starts SwayDown. The graphics driver keeps a cache in the home folder unless it is told
# otherwise before the program starts, so that is done here.
here=$(dirname "$(readlink -f "$0")")
export MESA_SHADER_CACHE_DIR="$here/data/browser/graphics" __GL_SHADER_DISK_CACHE_PATH="$here/data/browser/graphics"

# Where the system does not let SwayDown lock web pages into boxes of their own, it could not start
# at all. It then starts without, and says so.
rule=\${SWAYDOWN_RULE:-/proc/sys/kernel/apparmor_restrict_unprivileged_userns}
profile=\${SWAYDOWN_PROFILE:-/etc/apparmor.d/swaydown-portable}
if [ "$(cat "$rule" 2>/dev/null)" = 1 ]; then
  grep -qsF "\\"$here/app/swaydown\\"" "$profile" || set -- --no-sandbox "$@"
elif command -v unshare >/dev/null && ! unshare -Ur true 2>/dev/null; then
  set -- --no-sandbox "$@"
fi
exec "$here/app/swaydown" "$@"
`;

const ALLOW = `#!/bin/sh
# Ubuntu 24.04 and newer only let installed programs lock web pages into boxes of their own. This
# allows it for this copy of SwayDown. Run it once, and once more if you move the folder:
#
#   sudo ./allow-protection.sh
set -e
here=$(dirname "$(readlink -f "$0")")
if [ "$(id -u)" != 0 ]; then
  echo "Please run this with sudo."
  exit 1
fi
cat > /etc/apparmor.d/swaydown-portable <<END
abi <abi/4.0>,
include <tunables/global>

profile swaydown-portable "$here/app/swaydown" flags=(unconfined) {
  userns,
}
END
apparmor_parser --replace /etc/apparmor.d/swaydown-portable
echo "Done. Open SwayDown again."
`;

function writeLauncher(folder) {
  for (const [name, text] of Object.entries({ SwayDown: LAUNCHER, 'allow-protection.sh': ALLOW })) {
    writeFileSync(join(folder, name), text);
    chmodSync(join(folder, name), 0o755);
  }
}

// For the test of the launcher itself.
if (process.argv[2] === '--launcher') {
  writeLauncher(process.argv[3]);
  process.exit();
}

const target = process.argv[2];
const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const packaged = {
  'win-x64': 'win-unpacked',
  'win-arm64': 'win-arm64-unpacked',
  'mac-x64': 'mac/SwayDown.app',
  'mac-arm64': 'mac-arm64/SwayDown.app',
  'linux-x64': 'linux-unpacked',
  'linux-arm64': 'linux-arm64-unpacked',
}[target];
if (!packaged) throw new Error(`Unknown target: ${target}`);
const from = join('release', packaged);
if (!existsSync(from)) throw new Error(`${from} is not there. Package ${target} first.`);

const work = resolve('release', 'portable', target);
const folder = join(work, 'SwayDown');
rmSync(work, { recursive: true, force: true });
mkdirSync(folder, { recursive: true });
const copy = (to) => cpSync(from, to, { recursive: true, verbatimSymlinks: true });

const [system] = target.split('-');
if (system === 'win') {
  copy(folder);
} else if (system === 'linux') {
  copy(join(folder, 'app'));
  writeLauncher(folder);
} else {
  const app = join(folder, 'SwayDown.app');
  copy(app);
  // Lets the app know what it is even when macOS runs it from somewhere else. Adding a file
  // breaks the signature of the app around it, so that one is made again.
  writeFileSync(join(app, 'Contents/Resources/portable.txt'), '');
  if (process.platform === 'darwin') execFileSync('codesign', ['--force', '--sign', '-', app], { stdio: 'inherit' });
}

writeFileSync(
  join(folder, 'portable.txt'),
  `This file makes SwayDown portable: everything it saves goes into the "data" folder next to it,
and the videos you download go into "downloads" unless you choose another place.

The "data" folder includes your YouTube sign-in. Anyone who has a copy of it can use your
account, so treat it like a key.
`,
);
mkdirSync(join(folder, 'data'));

const archive = resolve('release', `SwayDown-${version}-${target}-portable.${system === 'linux' ? 'tar.gz' : 'zip'}`);
rmSync(archive, { force: true });
const run = (command, ...args) => execFileSync(command, args, { cwd: work, stdio: 'inherit' });
if (system === 'linux') run('tar', '--owner=0', '--group=0', '-czf', archive, 'SwayDown');
else if (process.platform === 'win32') run(join(process.env.SystemRoot, 'System32/tar.exe'), '-a', '-cf', archive, 'SwayDown');
else if (process.platform === 'darwin') run('ditto', '-c', '-k', '--keepParent', 'SwayDown', archive);
else run('zip', '-qry', archive, 'SwayDown');
rmSync(work, { recursive: true, force: true });
console.log(archive);
