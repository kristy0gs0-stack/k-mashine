// Список файлов программы и номер версии, который меняется при любом изменении в них.
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
const root = new URL('../', import.meta.url);
const list = (dir, re) => readdirSync(new URL(dir, root)).filter(f => !f.startsWith('.') && re.test(f)).sort().map(f => dir + f);
export function swFiles() {
  const files = ['index.html', 'manifest.webmanifest', 'greeting.txt', ...list('css/', /\.css$/), ...list('js/', /\.js$/), ...list('icons/', /(\.png|tree\.svg|trees\.svg)$/)];
  const hash = createHash('sha256');
  for (const f of files) hash.update(f).update(readFileSync(new URL(f, root)));
  return { files, version: hash.digest('hex').slice(0, 12) };
}
