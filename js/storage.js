// Точка хранится только в телефоне, сразу в двух местах: IndexedDB и localStorage.
export class SaveError extends Error {}

const validPoint = p => !!p && typeof p === 'object'
  && [p.lat, p.lon, p.accuracy, p.savedAt].every(Number.isFinite)
  && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180;
const pick = p => ({ lat: p.lat, lon: p.lon, accuracy: p.accuracy, savedAt: p.savedAt });
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function clean(raw) {
  if (!raw || raw.v !== 1 || !Number.isFinite(raw.rev)) return null;
  return {
    v: 1, rev: raw.rev,
    car: validPoint(raw.car) ? pick(raw.car) : null,
    previous: validPoint(raw.previous) ? pick(raw.previous) : null,
  };
}

/** Молчание хранилища считаем отказом, чтобы программа не зависла. */
function inTime(promise, ms) {
  let timer;
  const limit = new Promise((_, no) => { timer = setTimeout(() => no(new Error('Хранилище не отвечает')), ms); });
  return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
}

export function createStore(backends, limitMs = 4000) {
  async function newest() {
    const results = await Promise.allSettled(backends.map(b => inTime(b.read(), limitMs)));
    if (results.every(r => r.status === 'rejected')) throw new Error('Память телефона недоступна');
    return results.map(r => r.status === 'fulfilled' ? clean(r.value) : null)
      .filter(Boolean).sort((a, b) => b.rev - a.rev)[0] ?? { v: 1, rev: 0, car: null, previous: null };
  }

  /** Пишет и тут же перечитывает. Успех — только если прочиталось ровно то, что записали. */
  async function commit(next) {
    const checks = await Promise.allSettled(backends.map(b => inTime((async () => {
      await b.write(next);
      return same(clean(await b.read()), next);
    })(), limitMs)));
    if (!checks.some(c => c.status === 'fulfilled' && c.value)) throw new SaveError('Телефон не записал точку');
  }

  return {
    async load() { const { car, previous } = await newest(); return { car, previous }; },
    async saveCar(point) {
      if (!validPoint(point)) throw new SaveError('Нет координат');
      const old = await newest().catch(() => ({ rev: 0, car: null, previous: null }));
      await commit({ v: 1, rev: old.rev + 1, car: pick(point), previous: old.car ?? old.previous });
    },
    async restorePrevious() {
      const old = await newest();
      if (!old.previous) throw new SaveError('Прежней точки нет');
      await commit({ v: 1, rev: old.rev + 1, car: old.previous, previous: old.car });
    },
  };
}

export const localBackend = (key = 'k-mashine') => ({
  async read() { return JSON.parse(localStorage.getItem(key)); },
  async write(v) { localStorage.setItem(key, JSON.stringify(v)); },
});

export function idbBackend(name = 'k-mashine') {
  const open = () => new Promise((ok, no) => {
    const r = indexedDB.open(name, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('state');
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
    r.onblocked = () => no(new Error('База занята'));
  });
  const run = async (mode, fn) => {
    const db = await open();
    try {
      return await new Promise((ok, no) => {
        // strict: «записано» значит, что данные дошли до постоянной памяти телефона
        const tx = db.transaction('state', mode, { durability: 'strict' });
        const req = fn(tx.objectStore('state'));
        tx.oncomplete = () => ok(req.result);
        tx.onerror = tx.onabort = () => no(tx.error);
      });
    } finally { db.close(); }
  };
  return {
    read: () => run('readonly', s => s.get('current')),
    write: v => run('readwrite', s => s.put(v, 'current')),
  };
}

/** Для демо: ничего не пишет в телефон. */
export function memoryBackend(initial = null) {
  let value = initial;
  return { async read() { return structuredClone(value); }, async write(v) { value = structuredClone(v); } };
}
