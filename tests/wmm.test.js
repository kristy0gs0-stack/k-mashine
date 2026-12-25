import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { magneticField, declination, decimalYear } from '../js/wmm.js';
import { WMM } from '../js/wmm-data.js';

const read = f => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8');
const rows = t => t.split('\n').filter(l => l.trim() && !l.startsWith('#')).map(l => l.trim().split(/\s+/).map(Number));

test('коэффициенты в программе совпадают с файлом NOAA WMM2025.COF', () => {
  const lines = read('WMM2025.COF').split('\n').slice(1).map(l => l.trim().split(/\s+/).map(v => Number(v) + 0)).filter(l => l.length === 6);
  assert.equal(lines.length, 90);
  assert.equal(WMM.epoch, 2025);
  assert.deepEqual(WMM.coef, lines);
});
// Столбцы: дата, высота, широта, долгота, X, Y, Z, H, F, I, D
test('официальные контрольные значения NOAA с сайта: поле и склонение', () => {
  const r = rows(read('WMM2025_TEST_VALUES.txt'));
  assert.equal(r.length, 12);
  for (const [year, alt, lat, lon, X, Y, Z, , , , D] of r) {
    const f = magneticField(lat, lon, alt, year);
    for (const [k, v] of [['x', X], ['y', Y], ['z', Z]]) assert.ok(Math.abs(f[k] - v) <= 0.06, `${k} в ${lat},${lon} ${year}: ${f[k]} / ${v}`);
    assert.ok(Math.abs(declination(lat, lon, alt, year) - D) <= 0.0051, `D в ${lat},${lon} ${year}`);
  }
});
test('официальные 100 контрольных точек NOAA из архива: склонение', () => {
  const r = rows(read('WMM2025_TestValues.txt'));
  assert.equal(r.length, 100);
  for (const [year, alt, lat, lon, D] of r) {
    const got = declination(lat, lon, alt, year);
    assert.ok(Math.abs(got - D) <= 0.0051, `${lat},${lon} ${alt} км ${year}: ${got} / ${D}`);
  }
});
test('дата превращается в год с дробью', () => {
  assert.equal(decimalYear(Date.UTC(2025, 0, 1)), 2025);
  assert.ok(Math.abs(decimalYear(Date.UTC(2026, 6, 2, 12)) - 2026.5) < 0.001);
});
