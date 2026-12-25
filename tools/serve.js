// Маленький сервер для проверки на компьютере: npm start
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, normalize } from 'node:path';
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json' };
const root = new URL('../', import.meta.url), port = Number(process.env.PORT) || 8123;
createServer(async (req, res) => {
  try {
    let path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^\/+/, '');
    if (path.split('/').some(p => p.startsWith('.'))) throw 0;
    if (!path || path.endsWith('/')) path += 'index.html';
    const body = await readFile(new URL(encodeURI(path), root));
    res.writeHead(200, { 'Content-Type': types[extname(path)] ?? 'application/octet-stream', 'Cache-Control': 'max-age=600' });
    res.end(body);
  } catch { res.writeHead(404); res.end('Нет такого файла'); }
}).listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}`));
