import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore, SaveError } from '../js/storage.js';

const mem = (init = null) => ({ value: init, async read() { return structuredClone(this.value); }, async write(v) { this.value = structuredClone(v); } });
const A = { lat: 61, lon: 95, accuracy: 6, savedAt: 1000 }, B = { lat: 61.01, lon: 95.02, accuracy: 9, savedAt: 2000 };

test('точка сохраняется и читается после «перезапуска»', async () => {
  const m = mem(); await createStore([m]).saveCar(A);
  assert.deepEqual((await createStore([m]).load()).car, A);
});
test('пустое хранилище — машины нет', async () => {
  assert.deepEqual(await createStore([mem()]).load(), { car: null, previous: null });
});
test('новая точка сохраняет прежнюю, и её можно вернуть', async () => {
  const s = createStore([mem()]); await s.saveCar(A); await s.saveCar(B);
  assert.deepEqual(await s.load(), { car: B, previous: A });
  await s.restorePrevious();
  assert.deepEqual(await s.load(), { car: A, previous: B });
});
test('память молча не записала — это ошибка, а не «Машина запомнена»', async () => {
  const liar = { async read() { return null; }, async write() {} };
  await assert.rejects(createStore([liar]).saveCar(A), SaveError);
});
test('память записала не то — тоже ошибка', async () => {
  const m = mem(); m.write = async v => { m.value = { ...structuredClone(v), car: { ...v.car, lat: 0 } }; };
  await assert.rejects(createStore([m]).saveCar(A), SaveError);
});
test('неудачная запись не портит прежнюю машину', async () => {
  const m = mem(); const s = createStore([m]); await s.saveCar(A);
  m.write = async () => { throw new Error('нет места'); };
  await assert.rejects(s.saveCar(B), SaveError);
  assert.deepEqual((await s.load()).car, A);
});
test('одно хранилище сломано — второе выручает', async () => {
  const broken = { async read() { throw new Error('x'); }, async write() { throw new Error('x'); } };
  const s = createStore([broken, mem()]); await s.saveCar(A);
  assert.deepEqual((await s.load()).car, A);
});
test('хранилища разошлись — берётся самая новая запись', async () => {
  const a = mem(), b = mem(); await createStore([a, b]).saveCar(A);
  await createStore([b]).saveCar(B);
  assert.deepEqual((await createStore([a, b]).load()).car, B);
});
test('все хранилища недоступны при чтении — ошибка, а не «машины нет»', async () => {
  const broken = { async read() { throw new Error('x'); }, async write() {} };
  await assert.rejects(createStore([broken]).load());
});
test('испорченная запись не принимается за машину', async () => {
  for (const car of [{ lat: 'x', lon: 1 }, { lat: 95, lon: 1, accuracy: 5, savedAt: 1 }, 5])
    assert.equal((await createStore([mem({ v: 1, rev: 1, car, previous: null })]).load()).car, null);
});
test('нельзя сохранить точку без координат', async () => {
  await assert.rejects(createStore([mem()]).saveCar({ lat: NaN, lon: 1, accuracy: 1, savedAt: 1 }), SaveError);
});
test('без прежней точки возвращать нечего', async () => {
  const s = createStore([mem()]); await s.saveCar(A);
  await assert.rejects(s.restorePrevious(), SaveError);
  assert.deepEqual((await s.load()).car, A);
});
test('одно хранилище молчит — программа не зависает и берёт второе', async () => {
  const silent = { read: () => new Promise(() => {}), write: () => new Promise(() => {}) };
  const s = createStore([silent, mem()], 50); await s.saveCar(A);
  assert.deepEqual((await s.load()).car, A);
});
