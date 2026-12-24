// A new version installed over the one a person has. Only runs when PHONE_OLD_APK names that one.

import assert from 'node:assert/strict';
import { isLarge, shrink } from './fingers.ts';
import { html, PACKAGE, pause, phoneTest, shell, until } from './harness.ts';
import { adb } from './phone.ts';
import { player, playing, watch } from './player.ts';
import type { Request } from '../stand-in/internet.ts';

const OLD = process.env['PHONE_OLD_APK'];
const NEW = 'apps/android/app/build/outputs/apk/release/app-x86_64-release.apk';
const version = async () => Number(/versionCode=(\d+)/.exec(await shell(`dumpsys package ${PACKAGE}`))?.[1]);

if (OLD) {
  await adb('uninstall', PACKAGE).catch(() => {});
  await adb('install', OLD);
}

const site = (request: Request) =>
  player(request) ??
  (request.url.pathname === '/signin'
    ? { status: 302, headers: { location: '/', 'set-cookie': 'LOGIN_INFO=mine; Path=/; Max-Age=9999999; Secure; HttpOnly' } }
    : html(`<h1>Start</h1><p id="who">${request.headers.cookie ?? 'nobody'}</p><script>localStorage.mine ??= 'kept';</script>`));

phoneTest('installed over the version before, the sign-in and the switches stay, and everything new is there', async (phone) => {
  const before = await version();
  await phone.page.evaluate(`void (location.href = '/signin')`);
  await until(() => phone.page.evaluate(`document.querySelector('#who')?.textContent.includes('LOGIN_INFO=mine')`), 'the sign-in');
  await phone.flick('Plain links');
  await phone.key('HOME');
  await pause(1500);

  await adb('install', '-r', NEW);
  assert.ok((await version()) > before, 'a higher number, or a phone refuses it');
  await phone.restart();
  assert.deepEqual(await phone.page.evaluate(`[document.querySelector('#who').textContent, localStorage.mine]`), ['LOGIN_INFO=mine', 'kept']);
  const kept = await shell(`cat /data/data/${PACKAGE}/shared_prefs/settings.xml`);
  assert.match(kept, /name="plainLinks" value="false"/);
  // The new parts beside the page have taken the place of the old ones.
  await watch(phone, '/watch?v=first&loop');
  await until(() => isLarge(phone), 'the video on its own page');
  await shrink(phone);
  assert.equal((await playing(phone)).paused, false);
  assert.match(await phone.screen(), /Video first/);
}, { site, minutes: 4, unless: !OLD && 'there is no version from before' });
