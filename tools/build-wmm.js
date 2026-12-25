// Переносит официальные коэффициенты NOAA (WMM2025.COF) в js/wmm-data.js без ручного набора.
import { readFileSync, writeFileSync } from 'node:fs';
const lines = readFileSync(new URL('../tests/fixtures/WMM2025.COF', import.meta.url), 'utf8').split('\n');
const [epoch, model] = lines[0].trim().split(/\s+/);
const coef = lines.slice(1).map(l => l.trim().split(/\s+/).map(Number)).filter(l => l.length === 6);
if (coef.length !== 90 || coef.flat().some(Number.isNaN)) throw new Error('Неожиданный формат файла коэффициентов');
writeFileSync(new URL('../js/wmm-data.js', import.meta.url),
`// Создано программой tools/build-wmm.js из официального файла NOAA. Руками не править.
// Источник: https://www.ncei.noaa.gov/products/world-magnetic-model (${model}), действует до конца 2029 года.
// Столбцы: n, m, g, h, изменение g за год, изменение h за год.
export const WMM = { epoch: ${Number(epoch)}, coef: [
${coef.map(c => `  ${JSON.stringify(c)}`).join(',\n')}
] };
`);
