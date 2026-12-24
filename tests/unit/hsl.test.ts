import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toHex, toHsl } from '../../packages/core/src/hsl.ts';

test('takes a colour apart', () => {
  assert.deepEqual(toHsl('#ff0000'), { hue: 0, strength: 100, brightness: 50 });
  assert.deepEqual(toHsl('#8df7cd'), { hue: 156, strength: 87, brightness: 76 });
  assert.deepEqual(toHsl('#212121'), { hue: 0, strength: 0, brightness: 13 });
  assert.deepEqual(toHsl('#ffffff'), { hue: 0, strength: 0, brightness: 100 });
});

test('puts it together again', () => {
  for (const color of ['#000000', '#ffffff', '#ff0000', '#00ff00', '#0000ff', '#808080']) assert.equal(toHex(toHsl(color)), color);
  // Whole numbers lose a little, which nobody sees.
  for (const color of ['#8df7cd', '#c2410c', '#3ea6ff', '#fff4e0']) {
    const [was, is] = [color, toHex(toHsl(color))].map((one) => one.match(/[0-9a-f]{2}/g)!.map((part) => Number.parseInt(part, 16)));
    was!.forEach((part, at) => assert.ok(Math.abs(part - is![at]!) <= 3, `${color} became ${is}`));
  }
});
