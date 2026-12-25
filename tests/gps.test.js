import test from 'node:test';
import assert from 'node:assert/strict';
import { GpsTracker, isFresh, FixCollector } from '../js/gps.js';

const T = 1_800_000_000_000;
const pos = (timestamp, accuracy = 8, extra = {}) => ({ timestamp, coords: { latitude: 61, longitude: 95, accuracy, heading: null, speed: null, ...extra } });

test('свежие данные: 15 секунд ещё годятся, больше — уже нет', () => {
  const fix = new GpsTracker().accept(pos(T), T + 100);
  assert.equal(isFresh(fix, T + 15000), true);
  assert.equal(isFresh(fix, T + 15001), false);
  assert.equal(isFresh(null, T), false);
});
test('старое место из памяти телефона не выдаётся за свежее', () => {
  const fix = new GpsTracker().accept(pos(T - 600000), T);
  assert.equal(isFresh(fix, T), false);
});
test('повтор одного и того же старого места не делает его свежим', () => {
  const g = new GpsTracker(); let fix;
  for (let i = 0; i < 10; i++) fix = g.accept(pos(T), T + i * 5000);
  assert.equal(isFresh(fix, T + 45000), false);
});
test('часы телефона сбиты, но GPS живой: после нескольких показаний верим', () => {
  for (const skew of [120000, -120000]) {
    const g = new GpsTracker(); let fix = g.accept(pos(T - skew), T);
    assert.equal(isFresh(fix, T), false, 'первому показанию не верим');
    for (let i = 1; i <= 3; i++) fix = g.accept(pos(T - skew + i * 1000), T + i * 1000 + 40);
    assert.equal(isFresh(fix, T + 3100), true, `сдвиг ${skew}`);
    assert.equal(isFresh(fix, T + 3100 + 16000), false, 'и всё равно устаревает');
  }
});
test('пачка старых показаний, пришедшая разом, свежей не считается', () => {
  const g = new GpsTracker(); let fix;
  for (let i = 0; i < 5; i++) fix = g.accept(pos(T - 100000 + i * 1000), T + i);
  assert.equal(isFresh(fix, T + 5), false);
});
test('перевод часов назад не делает старые данные вечными', () => {
  const fix = new GpsTracker().accept(pos(T), T);
  assert.equal(isFresh(fix, T - 3600000), false);
});
test('испорченные координаты отбрасываются', () => {
  const g = new GpsTracker();
  assert.equal(g.accept({ timestamp: T, coords: { latitude: NaN, longitude: 1, accuracy: 5 } }, T), null);
  assert.equal(g.accept({ timestamp: T, coords: { latitude: 1, longitude: 1, accuracy: undefined } }, T), null);
});
test('курс движения берём только на ходу', () => {
  assert.equal(new GpsTracker().accept(pos(T, 8, { heading: 40, speed: 1.2 }), T).course, 40);
  assert.equal(new GpsTracker().accept(pos(T, 8, { heading: 40, speed: 0.2 }), T).course, null);
  assert.equal(new GpsTracker().accept(pos(T, 8, { heading: NaN, speed: 0 }), T).course, null);
  assert.equal(new GpsTracker().accept(pos(T, 60, { heading: 40, speed: 1.2 }), T).course, null);
});

const fix = (measuredAt, accuracy) => ({ lat: 61, lon: 95, accuracy, measuredAt });
test('сохранение: из нескольких показаний берётся самое точное', () => {
  const c = new FixCollector(T);
  for (const [i, a] of [40, 12, 7, 9, 25].entries()) c.add(fix(T + i * 1000, a));
  assert.equal(c.best.accuracy, 7);
  assert.equal(c.status(T + 4000), 'collecting');
  assert.equal(c.status(T + 8000), 'done');
});
test('сохранение: очень точное показание позволяет закончить раньше, но не мгновенно', () => {
  const c = new FixCollector(T); c.add(fix(T + 500, 4));
  assert.equal(c.status(T + 1000), 'collecting');
  assert.equal(c.status(T + 3000), 'done');
});
test('сохранение: показание, снятое до нажатия кнопки, не годится', () => {
  const c = new FixCollector(T); c.add(fix(T - 5000, 3));
  assert.equal(c.best, null);
});
test('сохранение: хуже 30 м — предупредить, ровно 30 м — можно', () => {
  const bad = new FixCollector(T); bad.add(fix(T + 1000, 31)); assert.equal(bad.status(T + 8000), 'weak');
  const ok = new FixCollector(T); ok.add(fix(T + 1000, 30)); assert.equal(ok.status(T + 8000), 'done');
});
test('сохранение: «подождать ещё» продолжает искать и помнит лучшее', () => {
  const c = new FixCollector(T); c.add(fix(T + 1000, 50)); c.extend(T + 9000, 20000);
  assert.equal(c.status(T + 10000), 'collecting');
  c.add(fix(T + 12000, 18)); assert.equal(c.status(T + 12000), 'done');
});
test('сохранение: GPS совсем молчит — честно говорим', () => {
  const c = new FixCollector(T);
  assert.equal(c.status(T + 20000), 'collecting');
  assert.equal(c.status(T + 30000), 'nofix');
});
