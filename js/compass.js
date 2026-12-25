import { norm360, delta180 } from './geo.js';

const RAD = Math.PI / 180;

/**
 * Куда смотрит верх телефона, если экран «положить» на землю кратчайшим поворотом.
 * Так наклон к лицу и крен вбок не сбивают стрелку. Если экран смотрит вниз — null.
 */
export function headingFromEuler(alpha, beta, gamma) {
  if (![alpha, beta, gamma].every(Number.isFinite)) return null;
  const b = beta * RAD / 2, g = gamma * RAD / 2, a = alpha * RAD / 2;
  const s = Math.sin(b) * Math.sin(g), c = Math.cos(b) * Math.cos(g);
  const z = s * Math.cos(a) + c * Math.sin(a), w = c * Math.cos(a) - s * Math.sin(a);
  if (z * z + w * w < 0.12) return null; // экран повёрнут вниз больше чем на ~140°
  return norm360(-2 * Math.atan2(z, w) / RAD);
}

/** Событие от настоящего компаса, даже если направления в нём сейчас нет. */
export const isCompassEvent = e => e.type === 'deviceorientationabsolute' || typeof e.webkitCompassHeading === 'number';

/** Магнитное направление из события датчика или null, если это не настоящий компас. */
export function readOrientation(e) {
  if (Number.isFinite(e.webkitCompassHeading)) {
    if (e.webkitCompassHeading < 0) return null;
    const acc = e.webkitCompassAccuracy;
    return { heading: norm360(e.webkitCompassHeading), poor: Number.isFinite(acc) && (acc < 0 || acc > 30) };
  }
  if (e.type !== 'deviceorientationabsolute' || e.absolute !== true) return null;
  const heading = headingFromEuler(e.alpha, e.beta, e.gamma);
  return heading === null ? null : { heading, poor: false };
}

export const trueHeading = (magnetic, declinationDeg, screenAngle) =>
  norm360(magnetic + declinationDeg + screenAngle);

/**
 * Ловит врущий компас: сравнивает его с направлением движения по GPS на ходу.
 * Беспорядочную разницу (телефон болтается в руке) не считает ошибкой.
 */
export class CompassCheck {
  suspect = false;
  #samples = [];

  add({ compass, course, speed, at }) {
    if (compass === null || course === null || !(speed > 0.7)) return;
    this.#samples.push({ at, diff: delta180(course, compass) });
    this.#samples = this.#samples.filter(s => at - s.at <= 10000 && s.at <= at);
    const all = this.#samples, last = all.slice(-4);
    if (this.suspect) {
      if (last.length === 4 && steady(last, m => m < 35)) this.suspect = false;
    } else if (all.length >= 6 && at - all[0].at >= 5000 && steady(all, m => m > 50)) {
      this.suspect = true;
    }
  }
}

function steady(samples, test) {
  let x = 0, y = 0;
  for (const { diff } of samples) { x += Math.cos(diff * RAD); y += Math.sin(diff * RAD); }
  return Math.hypot(x, y) / samples.length > 0.8 && test(Math.abs(Math.atan2(y, x) / RAD));
}
