import test from 'node:test';
import assert from 'node:assert/strict';
import { distanceM, bearingDeg, norm360, delta180, smoothAngle, formatDistance, compassPoint } from '../js/geo.js';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} получили ${a}, ждали ${b} ± ${tol}`);

test('расстояние: один градус широты — около 111,2 км', () => {
  near(distanceM({ lat: 0, lon: 0 }, { lat: 1, lon: 0 }), 111195, 5);
});
test('расстояние: на широте 60° градус долготы вдвое короче', () => {
  near(distanceM({ lat: 60, lon: 10 }, { lat: 60, lon: 11 }), 55597, 15);
});
test('расстояние: лесные 100 м считаются с точностью до метра', () => {
  near(distanceM({ lat: 61, lon: 95 }, { lat: 61 + 100 / 111195, lon: 95 }), 100, 0.5);
});
test('расстояние: ноль для одной и той же точки и верно через 180-й меридиан', () => {
  assert.equal(distanceM({ lat: 61, lon: 95 }, { lat: 61, lon: 95 }), 0);
  near(distanceM({ lat: 0, lon: 179.9995 }, { lat: 0, lon: -179.9995 }), 111.2, 0.5);
});
test('азимут: четыре стороны света', () => {
  const o = { lat: 61, lon: 95 };
  near(bearingDeg(o, { lat: 61.01, lon: 95 }), 0, 0.01, 'север');
  near(bearingDeg(o, { lat: 61, lon: 95.01 }), 90, 0.01, 'восток');
  near(bearingDeg(o, { lat: 60.99, lon: 95 }), 180, 0.01, 'юг');
  near(bearingDeg(o, { lat: 61, lon: 94.99 }), 270, 0.01, 'запад');
});
test('азимут: учитывает, что на севере градус долготы короче', () => {
  near(bearingDeg({ lat: 60, lon: 10 }, { lat: 60.001, lon: 10.002 }), 45, 0.05);
});
test('углы: приведение к 0–360 и короткий путь через 0/360', () => {
  assert.equal(norm360(-10), 350);
  assert.equal(norm360(360), 0);
  assert.equal(norm360(725), 5);
  assert.equal(delta180(350, 10), 20);
  assert.equal(delta180(10, 350), -20);
  assert.equal(delta180(90, 90), 0);
});
test('плавность: от 350° к 10° стрелка идёт через 0, а не вокруг', () => {
  let a = 350; const seen = [];
  for (let i = 0; i < 60; i++) { a = smoothAngle(a, 10, 16, 120); seen.push(norm360(a)); }
  near(norm360(a), 10, 0.5);
  assert.ok(seen.every(v => v >= 350 || v <= 10.001), 'стрелка вышла за короткую дугу');
});
test('плавность: угол не «перематывается» — новое значение рядом со старым', () => {
  assert.ok(Math.abs(smoothAngle(719, 2, 16, 120) - 719) < 3);
});
test('плавность: после долгой паузы сразу верное направление', () => {
  near(norm360(smoothAngle(0, 170, 5000, 120)), 170, 0.01);
});
test('расстояние словами', () => {
  assert.equal(formatDistance(3.2), '3 м');
  assert.equal(formatDistance(47), '47 м');
  assert.equal(formatDistance(424), '420 м');
  assert.equal(formatDistance(996), '1 км');
  assert.equal(formatDistance(1340), '1,3 км');
  assert.equal(formatDistance(9960), '10 км');
  assert.equal(formatDistance(23400), '23 км');
});
test('сторона света словами', () => {
  assert.equal(compassPoint(0), 'север');
  assert.equal(compassPoint(359), 'север');
  assert.equal(compassPoint(44), 'северо-восток');
  assert.equal(compassPoint(271), 'запад');
});
