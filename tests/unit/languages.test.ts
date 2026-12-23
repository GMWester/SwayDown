import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { LANGUAGES } from '../../packages/core/src/languages.ts';
import { resolve } from 'node:path';

/** All languages YouTube translated subtitles into on 2026-12-23. */
const YOUTUBE = `aa ab af ak am ar as ay az ba be bg bho bn bo br bs ca ceb co crs cs cy da de dv dz ee el en eo es et eu fa fi fil fj fo fr
  fy ga gaa gd gl gn gu gv ha haw he hi hmn hr ht hu hy id ig is it iu iw ja jv ka kha kk kl km kn ko kri ku ky la lb lg ln lo lt lua luo lv mfe
  mg mi mk ml mn mr ms mt my ne new nl no nso ny oc om or os pa pam pl ps pt pt-PT qu rn ro ru rw sa sd sg si sk sl sm sn so sq sr ss st su sv
  sw ta te tg th ti tk tn to tr ts tt tum ug uk ur uz ve vi war wo xh yi yo zh-Hans zh-Hant zu`.split(/\s+/);

test('every language has a name in the engine SwayDown runs on, which knows fewer than Node does', () => {
  const electron: string = createRequire(import.meta.url)('electron');
  const module = pathToFileURL(resolve(import.meta.dirname, '../../packages/core/src/video-options.ts')).href;
  const code = `import(${JSON.stringify(module)}).then(({ languageName }) => console.log(JSON.stringify(${JSON.stringify(YOUTUBE)}.map(languageName))))`;
  const { stdout, stderr } = spawnSync(electron, ['--no-warnings', '-e', code], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, encoding: 'utf8' });
  assert.ok(stdout, stderr);
  const names = JSON.parse(stdout) as string[];
  const nameless = YOUTUBE.filter((code, index) => names[index] === code || !/^\p{Lu}/u.test(names[index]!));
  assert.deepEqual(nameless, []);
  assert.equal(names[YOUTUBE.indexOf('bo')], 'Tibetan');
});

test('the languages offered for a playlist are in order and all different', () => {
  const names = LANGUAGES.map(({ name }) => name);
  assert.deepEqual(names, [...new Set(names)].sort((a, b) => a.localeCompare(b, 'en')));
  assert.ok(names.includes('Spanish') && names.includes('Japanese'));
});
