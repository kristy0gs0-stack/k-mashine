import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { swFiles } from '../tools/sw-files.js';

const root = new URL('../', import.meta.url);
const read = f => readFileSync(new URL(f, root), 'utf8');
const { files, version } = swFiles();
const code = files.filter(f => /\.(html|css|js|webmanifest)$/.test(f));

test('sw.js собран из текущих файлов (если нет — выполните npm run build)', () => {
  const sw = read('sw.js');
  assert.ok(sw.includes(`'${version}'`), 'версия sw.js устарела');
  for (const f of files) assert.ok(sw.includes(`"${f}"`), f);
});
test('всё, на что ссылается программа, хранится для работы без сети', () => {
  const refs = [];
  for (const m of read('index.html').matchAll(/(?:src|href)="([^"?]+)"/g)) refs.push(m[1]);
  for (const m of read('css/style.css').matchAll(/url\("\.\.\/([^"]+)"\)/g)) refs.push(m[1]);
  for (const f of files.filter(f => f.endsWith('.js'))) for (const m of read(f).matchAll(/from '\.\/([^']+)'/g)) refs.push(`js/${m[1]}`);
  for (const i of JSON.parse(read('manifest.webmanifest')).icons) refs.push(i.src);
  assert.ok(refs.length > 15);
  for (const r of refs) { assert.ok(files.includes(r), `нет в sw.js: ${r}`); assert.ok(existsSync(new URL(r, root)), r); }
});
test('в программе нет обращений к чужим серверам', () => {
  for (const f of code) for (const line of read(f).split('\n')) {
    if (line.startsWith('// Источник:')) continue;
    assert.ok(!/https?:|\/\/[a-z0-9-]+\.[a-z]/i.test(line), `${f}: ${line}`);
  }
  assert.match(read('index.html'), /default-src 'none'.*connect-src 'self'/);
});
