import test from 'node:test';
import assert from 'node:assert/strict';
import { headingFromEuler, readOrientation, trueHeading, CompassCheck } from '../js/compass.js';
import { delta180, norm360 } from '../js/geo.js';

const near = (got, want, tol, msg = '') => assert.ok(got !== null && Math.abs(delta180(got, want)) <= tol, `${msg} получили ${got}, ждали ${want} ± ${tol}`);

// Независимая проверка: матрица поворота из стандарта W3C (Z-X'-Y'').
function matrix(a, b, g) {
  const r = Math.PI / 180, [ca, sa, cb, sb, cg, sg] = [Math.cos(a * r), Math.sin(a * r), Math.cos(b * r), Math.sin(b * r), Math.cos(g * r), Math.sin(g * r)];
  return [
    [ca * cg - sa * sb * sg, -cb * sa, cg * sa * sb + ca * sg],
    [cg * sa + ca * sb * sg, ca * cb, sa * sg - ca * cg * sb],
    [-cb * sg, sb, cb * cg]];
}
// «Кладём» экран на землю кратчайшим поворотом и смотрим, куда глядит его верх.
function layFlat(a, b, g) {
  const m = matrix(a, b, g), z = m.map(r => r[2]), y = m.map(r => r[1]);
  const k = [z[1], -z[0], 0], c = z[2], cross = [k[1] * y[2], -k[0] * y[2], k[0] * y[1] - k[1] * y[0]];
  const dot = k[0] * y[0] + k[1] * y[1];
  const v = [0, 1, 2].map(i => y[i] * c + cross[i] + k[i] * dot / (1 + c));
  return norm360(Math.atan2(v[0], v[1]) * 180 / Math.PI);
}

test('телефон лежит на ладони: направление равно 360 − alpha', () => {
  near(headingFromEuler(0, 0, 0), 0, 1e-9);
  near(headingFromEuler(270, 0, 0), 90, 1e-9);
  near(headingFromEuler(90, 0, 0), 270, 1e-9);
});
test('наклон к лицу от 0 до 120° не меняет направление, даже стоймя', () => {
  for (let b = 0; b <= 120; b += 5) near(headingFromEuler(300, b, 0), 60, 1e-6, `наклон ${b}°`);
});
test('крен вбок на ладони не меняет направление', () => {
  for (let g = -60; g <= 60; g += 10) near(headingFromEuler(300, 0, g), 60, 1e-6, `крен ${g}°`);
});
test('любой наклон совпадает с независимым расчётом через матрицу', () => {
  for (let a = 0; a < 360; a += 45) for (let b = -40; b <= 110; b += 10) for (let g = -50; g <= 50; g += 10)
    near(headingFromEuler(a, b, g), layFlat(a, b, g), 1e-6, `${a}/${b}/${g}`);
});
test('рядом с вертикалью нет скачков, хотя alpha и gamma прыгают', () => {
  // одно и то же положение телефона, записанное двумя способами
  near(headingFromEuler(300, 89.9, 0), headingFromEuler(120, 90.1, 180), 0.5);
  near(headingFromEuler(300, 90, 0), headingFromEuler(280, 90, 20), 1e-6);
});
test('экраном вниз или без данных направления нет', () => {
  assert.equal(headingFromEuler(0, 180, 0), null);
  assert.equal(headingFromEuler(null, null, null), null);
  assert.equal(headingFromEuler(NaN, 0, 0), null);
});
test('Android: берём только абсолютное событие, обычное — не компас', () => {
  near(readOrientation({ type: 'deviceorientationabsolute', absolute: true, alpha: 270, beta: 20, gamma: 0 }).heading, 90, 1e-6);
  assert.equal(readOrientation({ type: 'deviceorientation', absolute: false, alpha: 270, beta: 20, gamma: 0 }), null);
  assert.equal(readOrientation({ type: 'deviceorientationabsolute', absolute: false, alpha: 270, beta: 20, gamma: 0 }), null);
  assert.equal(readOrientation({ type: 'deviceorientationabsolute', absolute: true, alpha: null, beta: null, gamma: null }), null);
});
test('iPhone: webkitCompassHeading и признак плохой калибровки', () => {
  assert.deepEqual(readOrientation({ type: 'deviceorientation', webkitCompassHeading: 123, webkitCompassAccuracy: 10 }), { heading: 123, poor: false });
  assert.equal(readOrientation({ type: 'deviceorientation', webkitCompassHeading: 123, webkitCompassAccuracy: 45 }).poor, true);
  assert.equal(readOrientation({ type: 'deviceorientation', webkitCompassHeading: 123, webkitCompassAccuracy: -1 }).poor, true);
  assert.equal(readOrientation({ type: 'deviceorientation', webkitCompassHeading: -1, webkitCompassAccuracy: 10 }), null);
});
test('склонение прибавляется к магнитному направлению, поворот экрана тоже', () => {
  near(trueHeading(355, 9, 0), 4, 1e-9);
  near(trueHeading(5, -9, 0), 356, 1e-9);
  near(trueHeading(10, 0, 90), 100, 1e-9);
});

const walk = (c, n, compass, course, t0 = 0, speed = 1.3) => { for (let i = 0; i < n; i++) c.add({ compass: compass instanceof Function ? compass(i) : compass, course, speed, at: t0 + i * 1000 }); };
test('компас врёт: на ходу стабильно расходится с движением по GPS', () => {
  const c = new CompassCheck(); walk(c, 4, 90, 0); assert.equal(c.suspect, false, 'рано судить');
  walk(c, 6, 90, 0, 4000); assert.equal(c.suspect, true);
});
test('компас честный: небольшая разница и переход через ноль не считаются враньём', () => {
  const c = new CompassCheck(); walk(c, 20, i => i % 2 ? 350 : 15, 2); assert.equal(c.suspect, false);
});
test('телефон болтается в руке: беспорядочная разница — не повод обвинять компас', () => {
  const c = new CompassCheck(); walk(c, 20, i => (i * 97) % 360, 0); assert.equal(c.suspect, false);
});
test('стоя на месте компас не проверяется', () => {
  const c = new CompassCheck(); walk(c, 20, 90, 0, 0, 0.2); assert.equal(c.suspect, false);
});
test('после восьмёрки компас снова совпал с движением — предупреждение снимается', () => {
  const c = new CompassCheck(); walk(c, 10, 90, 0); assert.equal(c.suspect, true);
  walk(c, 5, 5, 0, 20000); assert.equal(c.suspect, false);
});
test('iPhone потерял направление: это событие компаса, старое направление надо забыть', async () => {
  const { isCompassEvent } = await import('../js/compass.js');
  assert.equal(isCompassEvent({ type: 'deviceorientation', webkitCompassHeading: -1 }), true);
  assert.equal(isCompassEvent({ type: 'deviceorientationabsolute' }), true);
  assert.equal(isCompassEvent({ type: 'deviceorientation', alpha: 10 }), false);
});
