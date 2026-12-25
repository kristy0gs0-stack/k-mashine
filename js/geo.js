// Расстояния и углы. Все углы в градусах, по часовой стрелке от истинного севера.
const RAD = Math.PI / 180;
const EARTH_M = 6371008.8;

export const norm360 = a => ((a % 360) + 360) % 360;

/** Кратчайший поворот от a к b: от −180 до 180. */
export const delta180 = (a, b) => {
  const d = norm360(b - a);
  return d > 180 ? d - 360 : d;
};

export function distanceM(a, b) {
  const p1 = a.lat * RAD, p2 = b.lat * RAD;
  const s = Math.sin((p2 - p1) / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin((b.lon - a.lon) * RAD / 2) ** 2;
  return 2 * EARTH_M * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** Азимут из точки a на точку b. */
export function bearingDeg(a, b) {
  const p1 = a.lat * RAD, p2 = b.lat * RAD, dl = (b.lon - a.lon) * RAD;
  return norm360(Math.atan2(
    Math.sin(dl) * Math.cos(p2),
    Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl)) / RAD);
}

/**
 * Плавное движение к цели коротким путём. Возвращает «непрерывный» угол
 * (может быть больше 360), чтобы экран не прокручивал стрелку вокруг.
 */
export const smoothAngle = (current, target, dtMs, tauMs) =>
  current + delta180(current, target) * (1 - Math.exp(-dtMs / tauMs));

export function formatDistance(m) {
  if (m < 95) return `${Math.round(m)} м`;
  if (m < 995) return `${Math.round(m / 10) * 10} м`;
  const km = m / 1000;
  const text = km < 9.95 ? String(Math.round(km * 10) / 10) : String(Math.round(km));
  return `${text.replace('.', ',')} км`;
}

const POINTS = ['север', 'северо-восток', 'восток', 'юго-восток', 'юг', 'юго-запад', 'запад', 'северо-запад'];
export const compassPoint = deg => POINTS[Math.round(norm360(deg) / 45) % 8];
