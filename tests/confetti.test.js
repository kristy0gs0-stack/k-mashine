import test from 'node:test';
import assert from 'node:assert/strict';
import { makeBurst, move, LIFE_S } from '../js/confetti.js';

const W = 412, H = 860;
const fly = seconds => { const all = makeBurst(W, H); const top = all.map(p => p.y); for (let t = 0; t < seconds; t += 1 / 60) all.forEach((p, i) => { move(p, 1 / 60, H); top[i] = Math.min(top[i], p.y); }); return { all, top }; };

test('конфетти вылетает с двух сторон и летит вверх', () => {
  const all = makeBurst(W, H);
  assert.ok(all.some(p => p.x < W / 2 && p.vx > 0) && all.some(p => p.x > W / 2 && p.vx < 0));
  assert.ok(all.every(p => p.vy < 0));
});
test('салют поднимается до верхней половины экрана', () => {
  const { top } = fly(2); assert.ok(top.filter(y => y < H / 2).length > top.length / 2);
});
test('к концу всё упало за край экрана', () => {
  assert.ok(fly(LIFE_S).all.every(p => p.y > H));
});
