export const FRESH_MS = 15000;
export const GOOD_ACCURACY_M = 30;

/** Свежие ли координаты. Время «из будущего» тоже не считается свежим. */
export function isFresh(fix, now) {
  if (!fix) return false;
  const age = now - fix.measuredAt;
  return age >= -2000 && age <= FRESH_MS;
}

/**
 * Превращает показания телефона в координаты с честным временем измерения.
 * Телефон иногда отдаёт старое место из памяти — его время мы не «освежаем».
 * Если же часы телефона сбиты, а показания идут ровным потоком, верим потоку.
 */
export class GpsTracker {
  #prev = null;
  #steady = 0;

  accept(position, receivedAt) {
    const { latitude: lat, longitude: lon, accuracy, heading, speed } = position.coords;
    if (![lat, lon, accuracy, position.timestamp].every(Number.isFinite) || accuracy < 0 || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
    const ts = position.timestamp;
    if (this.#prev) {
      const dTs = ts - this.#prev.ts, dRx = receivedAt - this.#prev.rx;
      const live = dTs >= 400 && Math.abs(dTs - dRx) <= Math.max(500, dTs * 0.3);
      this.#steady = live ? this.#steady + 1 : 0;
    }
    this.#prev = { ts, rx: receivedAt };
    const clockLooksRight = isFresh({ measuredAt: ts }, receivedAt);
    const measuredAt = clockLooksRight ? Math.min(ts, receivedAt) : this.#steady >= 3 ? receivedAt : ts;
    const moving = speed > 0.7 && Number.isFinite(heading) && accuracy <= GOOD_ACCURACY_M;
    return { lat, lon, accuracy, measuredAt, speed: speed ?? 0, course: moving ? heading : null };
  }
}

/** Собирает показания несколько секунд и помнит самое точное. */
export class FixCollector {
  best = null;
  #start; #deadline; #extended = false;

  constructor(startedAt, windowMs = 8000) {
    this.#start = startedAt;
    this.#deadline = startedAt + windowMs;
  }
  add(fix) {
    if (fix.measuredAt < this.#start - 1000) return;
    if (!this.best || fix.accuracy < this.best.accuracy) this.best = fix;
  }
  extend(now, ms) { this.#extended = true; this.#deadline = now + ms; }

  /** collecting — ждём, done — можно сохранять, weak — точность плохая, nofix — GPS молчит */
  status(now) {
    if (!this.best) return now < Math.max(this.#deadline, this.#start + 30000) ? 'collecting' : 'nofix';
    const a = this.best.accuracy;
    if (a <= 5 && now - this.#start >= 3000) return 'done';
    if (this.#extended && a <= GOOD_ACCURACY_M) return 'done';
    if (now < this.#deadline) return 'collecting';
    return a <= GOOD_ACCURACY_M ? 'done' : 'weak';
  }
}
