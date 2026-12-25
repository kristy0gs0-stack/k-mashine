import test from 'node:test';
import assert from 'node:assert/strict';
import { decide } from '../js/view.js';

const T = 1_800_000_000_000;
const car = { lat: 61, lon: 95, accuracy: 6, savedAt: T - 1e6 };
const at = (metersSouth, accuracy = 6, extra = {}) => ({ lat: 61 - metersSouth / 111195, lon: 95, accuracy, measuredAt: T, course: null, ...extra });
const base = { car, now: T, compass: 0, compassSuspect: false };

test('машина на севере: азимут минус направление телефона', () => {
  const v = decide({ ...base, fix: at(420), compass: 90 });
  assert.equal(v.mode, 'arrow'); assert.equal(v.source, 'compass');
  assert.ok(Math.abs(v.angle - 270) < 0.1); assert.ok(Math.abs(v.distance - 420) < 1);
});
test('данные старше 15 секунд: поиск GPS, направления нет', () => {
  const v = decide({ ...base, fix: at(420), now: T + 15001 });
  assert.equal(v.mode, 'search'); assert.equal(v.angle, null); assert.equal(v.source, null);
  assert.equal(Math.round(v.lastDistance), 420); assert.equal(Math.round(v.ageSec), 15);
});
test('GPS ещё не ответил: поиск', () => {
  const v = decide({ ...base, fix: null }); assert.equal(v.mode, 'search'); assert.equal(v.lastDistance, null);
});
test('ближе 15 м — машина рядом', () => {
  assert.equal(decide({ ...base, fix: at(14) }).mode, 'near');
  assert.equal(decide({ ...base, fix: at(17) }).mode, 'arrow');
});
test('ближе погрешности GPS — машина рядом', () => {
  assert.equal(decide({ ...base, fix: at(30, 35) }).mode, 'near');
  assert.equal(decide({ ...base, fix: at(40, 35) }).mode, 'arrow');
});
test('у границы «рядом» экран не мигает', () => {
  assert.equal(decide({ ...base, fix: at(17), wasNear: true }).mode, 'near');
  assert.equal(decide({ ...base, fix: at(22), wasNear: true }).mode, 'arrow');
});
test('погрешность в сотни метров — это не «рядом», а неточный GPS', () => {
  assert.equal(decide({ ...base, fix: at(400, 900) }).mode, 'imprecise');
  assert.equal(decide({ ...base, fix: at(5, 900) }).mode, 'imprecise');
});
test('компаса нет, но идём: направление по движению с пометкой', () => {
  const v = decide({ ...base, fix: at(420, 6, { course: 45 }), compass: null });
  assert.equal(v.mode, 'arrow'); assert.equal(v.source, 'course'); assert.ok(Math.abs(v.angle - 315) < 0.1);
});
test('компаса нет и стоим: стрелки нет, есть расстояние и азимут', () => {
  const v = decide({ ...base, fix: at(420), compass: null });
  assert.equal(v.mode, 'noheading'); assert.equal(v.angle, null); assert.ok(Math.abs(v.distance - 420) < 1);
});
test('компас врёт: на ходу верим движению, стоя — стрелку не показываем', () => {
  assert.equal(decide({ ...base, fix: at(420, 6, { course: 45 }), compassSuspect: true }).source, 'course');
  assert.equal(decide({ ...base, fix: at(420), compassSuspect: true }).mode, 'noheading');
});
test('курс движения старше 5 секунд не используется', () => {
  assert.equal(decide({ ...base, fix: at(420, 6, { course: 45 }), compass: null, now: T + 6000 }).mode, 'noheading');
});
test('ошибка GPS больше половины расстояния: направление примерное', () => {
  assert.equal(decide({ ...base, fix: at(60, 45) }).rough, true);
  assert.equal(decide({ ...base, fix: at(420, 45) }).rough, false);
});
test('грубый GPS и машина ненамного дальше его ошибки: стрелку не показываем', () => {
  assert.equal(decide({ ...base, fix: at(1000, 900) }).mode, 'imprecise');
  assert.equal(decide({ ...base, fix: at(1000, 200) }).mode, 'arrow');
});
test('машину сохранили грубо: рядом с точкой стрелка тоже примерная', () => {
  assert.equal(decide({ ...base, car: { ...car, accuracy: 300 }, fix: at(400) }).rough, true);
});
