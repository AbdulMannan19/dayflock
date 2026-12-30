import test from 'node:test';
import assert from 'node:assert/strict';
import { planWindows, splitPanes } from '../src/main/displays.mjs';

const d = (id, x, y, width, height) => ({ id, bounds: { x, y, width, height } });
const wide = d(1, 0, 0, 2048, 1152);
const tall = d(2, -1080, -161, 1080, 1920);
const strip = d(3, 2560, -19, 682, 2560);
const roles = (plan) => plan.map((w) => `${w.display.id}:${w.panes.map((p) => p.role).join('+')}`);

test('main and portrait monitors each get their own layout, a case screen is ignored', () => {
  assert.deepEqual(roles(planWindows([strip, tall, wide], { primaryId: 1 })), ['1:main', '2:day']);
});
test('the case screen joins in when switched on', () => {
  assert.deepEqual(roles(planWindows([strip, tall, wide], { primaryId: 1, third: true })), ['1:main', '2:day', '3:third']);
});
test('main stays on the landscape screen even when the portrait one is primary', () => {
  assert.deepEqual(roles(planWindows([wide, tall], { primaryId: 2 })), ['1:main', '2:day']);
});
test('two landscape monitors', () => {
  assert.deepEqual(roles(planWindows([wide, d(4, 2048, 0, 1920, 1080)], { primaryId: 1 })), ['1:main', '4:day']);
});
test('one monitor shows both', () => {
  assert.deepEqual(roles(planWindows([wide], { primaryId: 1, third: true })), ['1:day+main']);
  assert.deepEqual(roles(planWindows([tall], { primaryId: 2 })), ['2:main+day']);
});
test('panes fill a window of any size', () => {
  for (const [w, h] of [[2048, 1152], [1366, 768], [1080, 1920], [900, 700]]) {
    const total = splitPanes(w, h).reduce((n, p) => n + p.rect.width * p.rect.height, 0);
    assert.equal(total, w * h);
  }
});

test('everything can be kept on one monitor', () => {
  assert.deepEqual(planWindows([strip, tall, wide], { primaryId: 1, screens: 'tall' }).map((w) => [w.display.id, w.panes.length]), [[2, 2]]);
  assert.deepEqual(planWindows([strip, tall, wide], { primaryId: 1, screens: 'wide' }).map((w) => [w.display.id, w.panes.length]), [[1, 2]]);
  assert.equal(planWindows([wide], { primaryId: 1, screens: 'tall' }).length, 1);
});
