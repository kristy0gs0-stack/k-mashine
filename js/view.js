// Решает, что показать на экране с машиной. Чистый расчёт, без обращения к телефону.
import { distanceM, bearingDeg, norm360 } from './geo.js';
import { isFresh } from './gps.js';

export const NEAR_M = 15;
const MAX_USEFUL_ACCURACY_M = 50;
const COURSE_FRESH_MS = 5000;

/**
 * search — ищем GPS; imprecise — GPS слишком неточный; near — машина рядом;
 * noheading — расстояние есть, но неизвестно, куда повёрнут телефон; arrow — показываем стрелку.
 */
export function decide({ car, fix, now, compass, compassSuspect, wasNear = false }) {
  const none = { angle: null, source: null, distance: null, bearing: null, accuracy: fix?.accuracy ?? null, rough: false };
  if (!isFresh(fix, now)) return {
    ...none, mode: 'search',
    lastDistance: fix ? distanceM(fix, car) : null,
    ageSec: fix ? (now - fix.measuredAt) / 1000 : null,
  };
  const distance = distanceM(fix, car), bearing = bearingDeg(fix, car);
  const known = { ...none, distance, bearing };
  const limit = Math.max(NEAR_M, fix.accuracy);
  if (distance <= limit * (wasNear ? 1.3 : 1))
    return { ...known, mode: fix.accuracy > MAX_USEFUL_ACCURACY_M ? 'imprecise' : 'near' };

  // Ошибка в половину расстояния уводит стрелку до 30° в сторону
  const error = Math.max(fix.accuracy, car.accuracy);
  known.rough = error > distance / 2;
  if (fix.accuracy > MAX_USEFUL_ACCURACY_M && fix.accuracy > distance / 2) return { ...known, mode: 'imprecise' };

  let heading = null, source = null;
  if (compass !== null && !compassSuspect) [heading, source] = [compass, 'compass'];
  else if (fix.course !== null && now - fix.measuredAt <= COURSE_FRESH_MS) [heading, source] = [fix.course, 'course'];
  if (heading === null) return { ...known, mode: 'noheading' };
  return { ...known, mode: 'arrow', angle: norm360(bearing - heading), source };
}
