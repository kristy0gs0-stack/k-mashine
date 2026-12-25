// Магнитное поле Земли по модели WMM (NOAA/BGS). Нужна, чтобы перевести
// показания компаса (магнитный север) в направление от истинного севера.
import { WMM } from './wmm-data.js';

const RAD = Math.PI / 180, A = 6378.137, F = 1 / 298.257223563, RE = 6371.2, N = 12;

export function decimalYear(ms) {
  const y = new Date(ms).getUTCFullYear(), start = Date.UTC(y, 0, 1);
  return y + (ms - start) / (Date.UTC(y + 1, 0, 1) - start);
}

/** Составляющие поля в нТл: x — на север, y — на восток, z — вниз. */
export function magneticField(lat, lon, altKm, year) {
  const phi = lat * RAD, lam = lon * RAD, e2 = F * (2 - F);
  const rc = A / Math.sqrt(1 - e2 * Math.sin(phi) ** 2);
  const p = (rc + altKm) * Math.cos(phi), zz = (rc * (1 - e2) + altKm) * Math.sin(phi);
  const r = Math.hypot(p, zz), s = zz / r, c = Math.max(p / r, 1e-10), geo = Math.asin(s);

  // Присоединённые функции Лежандра в нормировке Шмидта и их производные по широте
  const P = [[1]], D = [[0]];
  for (let n = 1; n <= N; n++) {
    P[n] = []; D[n] = [];
    for (let m = 0; m <= n; m++) {
      if (m === n) {
        const k = n === 1 ? 1 : Math.sqrt(1 - 1 / (2 * n));
        P[n][n] = k * c * P[n - 1][n - 1];
        D[n][n] = k * (c * D[n - 1][n - 1] - s * P[n - 1][n - 1]);
      } else {
        const k2 = Math.sqrt((n - 1) ** 2 - m * m), q = Math.sqrt(n * n - m * m);
        const P2 = m <= n - 2 ? P[n - 2][m] : 0, D2 = m <= n - 2 ? D[n - 2][m] : 0;
        P[n][m] = ((2 * n - 1) * s * P[n - 1][m] - k2 * P2) / q;
        D[n][m] = ((2 * n - 1) * (c * P[n - 1][m] + s * D[n - 1][m]) - k2 * D2) / q;
      }
    }
  }

  const dt = year - WMM.epoch;
  let x = 0, y = 0, z = 0;
  for (const [n, m, g0, h0, gd, hd] of WMM.coef) {
    const g = g0 + dt * gd, h = h0 + dt * hd, q = (RE / r) ** (n + 2);
    const cm = Math.cos(m * lam), sm = Math.sin(m * lam), sum = g * cm + h * sm;
    x -= q * sum * D[n][m];
    y += q * m * (g * sm - h * cm) * P[n][m] / c;
    z -= q * (n + 1) * sum * P[n][m];
  }
  const d = geo - phi;
  return { x: x * Math.cos(d) - z * Math.sin(d), y, z: x * Math.sin(d) + z * Math.cos(d) };
}

/** Магнитное склонение: сколько прибавить к показаниям компаса. */
export function declination(lat, lon, altKm, year) {
  const f = magneticField(lat, lon, altKm, year);
  return Math.atan2(f.y, f.x) / RAD;
}
