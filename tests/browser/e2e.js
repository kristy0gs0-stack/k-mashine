// Проверка настоящего режима в Chrome: сохранение, датчики, перезапуск без сервера.
// Запуск: npm run test:browser (нужен установленный Google Chrome). Координаты выдуманные.
// Независимые части идут одновременно, у каждой свой Chrome и свой сервер.
import { spawn } from 'node:child_process';
import { rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const PARTS = ['first', 'compass', 'points', 'failures', 'careful'], part = process.argv[2];
if (!part) {
  const codes = await Promise.all(PARTS.map(name => new Promise(r => {
    let out = ''; const c = spawn('node', [fileURLToPath(import.meta.url), name]);
    c.stdout.on('data', d => out += d); c.stderr.on('data', d => out += d);
    c.on('close', code => { console.log(`[${name}]\n${out}`); r(code); });
  })));
  process.exit(codes.some(Boolean) ? 1 : 0);
}
const slot = PARTS.indexOf(part);
const root = fileURLToPath(new URL('../../', import.meta.url));
const profile = `${root}.tmp/chrome-e2e-${part}`, shots = `${root}.tmp/shots`, PORT = 8124 + slot, DEBUG = 9333 + slot, URL_ = `http://localhost:${PORT}/`;
const chrome = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
rmSync(profile, { recursive: true, force: true }); mkdirSync(profile, { recursive: true }); mkdirSync(shots, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));

const startServer = async () => {
  const p = spawn('node', ['tools/serve.js'], { cwd: root, env: { ...process.env, PORT } });
  await new Promise(r => p.stdout.once('data', r)); return p;
};
let server = await startServer();
const browser = spawn(chrome, ['--headless=new', `--user-data-dir=${profile}`, `--remote-debugging-port=${DEBUG}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });

let info;
for (let i = 0; i < 50 && !info; i++) { await sleep(200); info = await fetch(`http://127.0.0.1:${DEBUG}/json/version`).then(r => r.json()).catch(() => null); }
const ws = new WebSocket(info.webSocketDebuggerUrl);
await new Promise(r => ws.onopen = r);
let seq = 0; const waiting = new Map(), errors = [];
ws.onmessage = ({ data }) => {
  const m = JSON.parse(data);
  if (m.id) { const [ok, no] = waiting.get(m.id); m.error ? no(new Error(JSON.stringify(m.error))) : ok(m.result); }
  if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
  if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errors.push(`${m.params.entry.text} ${m.params.entry.url ?? ''}`);
};
const send = (method, params = {}, sessionId) => new Promise((ok, no) => { const id = ++seq; waiting.set(id, [ok, no]); ws.send(JSON.stringify({ id, method, params, sessionId })); });

async function openTab({ standalone = true, before = '' } = {}) {
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const s = (m, p) => send(m, p, sessionId);
  await Promise.all(['Page.enable', 'Runtime.enable', 'Log.enable'].map(m => s(m)));
  await s('Emulation.setDeviceMetricsOverride', { width: 412, height: 860, deviceScaleFactor: 1, mobile: true });
  await s('Emulation.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (Linux; Android 16; Pixel 10 Pro) AppleWebKit/537.36 Chrome/143.0.0.0 Mobile Safari/537.36' });
  // запускаем как с иконки
  await s('Page.addScriptToEvaluateOnNewDocument', { source: `${standalone ? "Object.defineProperty(navigator, 'standalone', { get: () => true });" : ''}${before}` });
  const js = async e => {
    const r = await s('Runtime.evaluate', { expression: `(async()=>{${e.includes('return') ? e : `return ${e}`}})()`, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception.description); return r.result.value;
  };
  const until = async (e, ms = 6000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(100)) if (await js(e)) return; throw new Error(`Не дождались: ${e}\nНа экране: ${await js('document.body.innerText')}`); };
  // как настоящий GPS: новое показание каждую секунду
  let gpsTimer;
  const gps = async (latitude, longitude, accuracy) => {
    const put = () => s('Emulation.setGeolocationOverride', { latitude, longitude, accuracy });
    clearInterval(gpsTimer); await put(); gpsTimer = setInterval(() => put().catch(() => {}), 1000);
  };
  // положение телефона: азимут верха (магнитный) и наклон к лицу
  const pose = async (az, tilt) => {
    const a = -az * Math.PI / 360, b = tilt * Math.PI / 360;
    await s('Emulation.setSensorOverrideReadings', { type: 'absolute-orientation', reading: { quaternion: { x: Math.cos(a) * Math.sin(b), y: Math.sin(a) * Math.sin(b), z: Math.sin(a) * Math.cos(b), w: Math.cos(a) * Math.cos(b) } } });
  };
  return {
    s, js, until, gps, pose,
    sensor: () => s('Emulation.setSensorOverrideEnabled', { enabled: true, type: 'absolute-orientation' }),
    go: () => s('Page.navigate', { url: URL_ }),
    click: id => s('Runtime.evaluate', { expression: `document.getElementById('${id}').click()`, userGesture: true }),
    screen: () => js("[...document.querySelectorAll('.screen')].find(x => !x.hidden).id"),
    shot: async n => writeFileSync(`${shots}/${n}.png`, Buffer.from((await s('Page.captureScreenshot')).data, 'base64')),
    silence: () => clearInterval(gpsTimer),
    close: () => (clearInterval(gpsTimer), send('Target.closeTarget', { targetId })),
  };
}
const permit = setting => send('Browser.setPermission', { permission: { name: 'geolocation' }, setting, origin: URL_ });
let n = 0; const ok = t => console.log(`✔ ${++n}. ${t}`);

const CAR = [61, 95];
/** Программа уже установлена, точка есть, сервер выключен. */
async function installedOffline() {
  const p = await openTab({ standalone: false }); await p.go();
  await p.until("document.querySelector('#install [data-offline]')?.className === 'offline ready'", 15000);
  await p.js(`localStorage.setItem('k-mashine-seen', '1'), localStorage.setItem('k-mashine', JSON.stringify({ v: 1, rev: 1, car: { lat: ${CAR[0]}, lon: ${CAR[1]}, accuracy: 7, savedAt: Date.now() - 60000 }, previous: null }));`);
  await p.close(); await stopServer();
}
async function stopServer() {
  server.kill(); await sleep(300);
  assert.equal(await fetch(URL_).then(() => 'жив', () => 'выключен'), 'выключен');
}
const saved = "document.getElementById('save-title').textContent === 'Машина запомнена'";

const scenarios = {
  async first() {
    let p = await openTab({ standalone: false }); await p.go();
    await p.until("document.querySelector('#install [data-offline]')?.className === 'offline ready'", 15000);
    assert.equal(await p.screen(), 'install'); await p.shot('01-install');
    assert.doesNotMatch(await p.js('document.body.innerText'), /Рождеством/);
    ok('в браузере видна установка, поздравление не раскрыто, программа сохранена для работы без сети'); await p.close();

    p = await openTab(); await p.gps(...CAR, 45); await p.go();
    await p.until("!document.getElementById('greeting').hidden"); await p.until("document.getElementById('greeting-text').textContent.length > 0");
    const colored = "const c = document.querySelector('canvas'); return !!c && c.getContext('2d').getImageData(0, 0, c.width, c.height).data.some(v => v > 0)";
    for (const n of [1, 2, 3]) { await sleep(450); await p.shot(`02-confetti-${n}`); if (n === 2) assert.equal(await p.js(colored), true); }
    assert.equal(await p.js("document.elementFromPoint(206, 810).id"), 'greeting-next');
    await p.until("!document.querySelector('canvas')", 9000); await p.shot('02-greeting'); ok('поздравление: конфетти летит, кнопку не закрывает и само исчезает');
    await p.click('greeting-next'); assert.equal(await p.screen(), 'howto'); await p.shot('03-howto');
    await p.click('howto-next'); assert.equal(await p.screen(), 'home');
    await p.until("document.getElementById('home-accuracy').textContent === '45 м'"); await p.shot('04-home'); ok('первый запуск: поздравление, три шага, главный экран с точностью GPS');

    await p.click('remember');
    await p.until("document.getElementById('save-title').textContent.includes('Точность пока 45')", 12000); await p.shot('05-weak');
    assert.match(await p.js("document.getElementById('save-text').textContent"), /ещё не запомнена/);
    assert.equal(await p.js("localStorage.getItem('k-mashine')"), null); ok('точность 45 м: предупреждение, ничего не записано');
    await p.click('save-main'); await p.gps(...CAR, 7);
    await p.until(saved, 12000); await p.shot('06-saved');
    const both = await p.js("const db = await new Promise(r => { const q = indexedDB.open('k-mashine'); q.onsuccess = () => r(q.result); }); const v = await new Promise(r => { const q = db.transaction('state').objectStore('state').get('current'); q.onsuccess = () => r(q.result); }); db.close(); return { idb: v, ls: JSON.parse(localStorage.getItem('k-mashine')) };");
    assert.deepEqual(both.idb, both.ls); assert.deepEqual([both.idb.car.lat, both.idb.car.lon, both.idb.car.accuracy], [...CAR, 7]);
    ok('после ожидания взята точная точка (7 м), она есть в обоих хранилищах');
    await p.click('save-main');
    await p.until("document.getElementById('dial').dataset.mode === 'near'"); await p.shot('07-near'); ok('у машины: «Машина рядом»'); await p.close();

    await stopServer();
    p = await openTab(); await p.sensor(); await p.gps(61 - 300 / 111195, 95, 6); await p.pose(0, 30); await p.go();
    await p.until("document.getElementById('dial').dataset.mode === 'arrow'", 8000);
    assert.equal(await p.js("document.getElementById('distance').textContent"), '300 м'); ok('сервер выключен: программа открылась заново, стрелка и 300 м сразу, без поздравления'); await p.close();
  },

  async compass() {
    await installedOffline();
    const p = await openTab({ before: "window.locks = []; const ask = WakeLock.prototype.request; WakeLock.prototype.request = async function (...a) { const l = await ask.apply(this, a); locks.push(l); return l; };" });
    await p.sensor(); await p.gps(61 - 300 / 111195, 95, 6); await p.pose(0, 30); await p.go();
    await p.until("document.getElementById('dial').dataset.mode === 'arrow'", 8000);
    // Машина точно на севере. Магнитный азимут телефона m => стрелка должна быть −(m + склонение).
    const decl = await p.js("const w = await import('./js/wmm.js'); return w.declination(61, 95, 0, w.decimalYear(Date.now()))");
    for (const [az, tilt] of [[0, 0], [90, 0], [90, 45], [200, 75], [315, 89], [315, 100], [359, 30], [1, 30]]) {
      await p.pose(az, tilt); await sleep(1300);
      const got = await p.js("return Number(document.getElementById('arrow').getAttribute('transform').match(/-?[\\d.]+/)[0])");
      const diff = ((got + az + decl) % 360 + 540) % 360 - 180;
      assert.ok(Math.abs(diff) < 1, `азимут ${az}, наклон ${tilt}: ошибка ${diff}°`);
    }
    await p.shot('08-arrow'); ok(`датчик Chrome (deviceorientationabsolute): 8 положений телефона, ошибка меньше 1° (склонение ${decl.toFixed(2)}°)`);
    await p.js("getSelection().selectAllChildren(document.getElementById('saved')); return 1"); await p.click('coords-button');
    await p.silence(); await sleep(12000);
    assert.equal(await p.js("document.getElementById('dial').dataset.mode"), 'arrow');
    await p.until("document.getElementById('dial').dataset.mode === 'search' && getComputedStyle(document.querySelector('#arrow path')).fill === 'rgb(109, 122, 115)'"); await p.shot('12-stale'); 
    await p.until("document.getElementById('coords-text').textContent.includes('устарели')"); await p.click('coords-close'); ok('старые координаты помечены «устарели», даже если на экране выделен текст');
    ok('GPS замолчал: через 15 секунд стрелка серая, «Ищу GPS…»');
    await p.gps(61 - 200 / 111195, 95, 6); await p.until("document.getElementById('distance').textContent === '200 м'"); ok('GPS вернулся: стрелка снова живая');
    await p.until('locks.length === 1 && !locks[0].released'); await p.js('return locks[0].release()');
    await p.until('locks.length === 2 && !locks[1].released'); ok('экран не гаснет, а после сброса запрет включается снова'); await p.close();
  },

  async points() {
    await installedOffline();
    const p = await openTab(); await p.sensor(); await p.pose(0, 30); await p.gps(61 - 300 / 111195, 95, 4); await p.go();
    await p.until("document.getElementById('distance').textContent === '300 м'", 8000);
    await p.click('new-point'); await p.shot('09-new-point');
    assert.match(await p.js("document.getElementById('point-dialog').innerText"), /Оставить как есть/);
    await p.click('point-cancel'); assert.equal((await p.js("JSON.parse(localStorage.getItem('k-mashine'))")).rev, 1); ok('«Новая точка» без подтверждения ничего не меняет');
    await p.click('new-point'); await p.click('point-new'); await p.until(saved, 12000); await p.click('save-main');
    await p.until("document.getElementById('dial').dataset.mode === 'near'"); await p.click('new-point'); await p.click('point-restore');
    await p.until("document.getElementById('distance').textContent === '300 м' && !document.getElementById('point-dialog').open"); assert.equal((await p.js("JSON.parse(localStorage.getItem('k-mashine'))")).car.lat, 61); ok('новая точка записана, прежняя возвращена, всё без сети');
    await p.click('coords-button'); await sleep(300); await p.shot('10-coords');
    assert.match(await p.js("document.getElementById('coords-text').textContent"), /Машина:\n61\.000000, 95\.000000[^]*Я:\n60\.99/); ok('координаты машины и свои видны текстом'); await p.close();
  },

  async failures() {
    await installedOffline();
    let p = await openTab({ before: "IDBObjectStore.prototype.put = () => { throw new Error('нет места') }; Storage.prototype.setItem = () => { throw new Error('нет места') };" });
    await p.gps(...CAR, 4); await p.go(); await p.until("!document.getElementById('find').hidden"); await p.click('new-point'); await p.click('point-new');
    await p.until("document.getElementById('save-title').textContent === 'Точка не записалась'", 12000);
    assert.equal(await p.js("JSON.parse(localStorage.getItem('k-mashine')).car.lat"), 61); ok('память сломана: честное «Точка не записалась», прежняя точка цела'); await p.close();

    await permit('denied'); p = await openTab(); await p.go();
    await p.until("document.getElementById('dial-text').textContent.includes('Нет доступа')"); await p.click('find-action'); await sleep(300);
    assert.equal(await p.js("document.getElementById('geo-dialog').scrollTop"), 0); await p.shot('11-denied'); ok('геолокация запрещена: объяснение, как включить'); await p.close();
  },
};

scenarios.careful = async () => {
  await installedOffline();
  const title = "document.getElementById('save-title').textContent", stored = "JSON.parse(localStorage.getItem('k-mashine'))";
  const hide = v => `Object.defineProperty(document, 'hidden', { configurable: true, get: () => ${v} }); document.dispatchEvent(new Event('visibilitychange'));`;
  let p = await openTab(); await p.sensor(); await p.pose(0, 30); await p.gps(61 - 300 / 111195, 95, 45); await p.go();
  await p.until("document.getElementById('dial').dataset.mode === 'arrow'", 8000);

  await p.click('new-point'); await p.click('point-new'); await p.until(`${title}.includes('Точность пока 45')`, 12000);
  await p.gps(61 - 500 / 111195, 95, 5); await p.until(`${title} === 'GPS стал точнее'`); await sleep(2500); await p.shot('13-better');
  assert.equal((await p.js(stored)).rev, 1); ok('не ответил и ушёл: точка сама не записывается');
  await p.js("const n = Date.now; Date.now = () => n() + 61000; return 1"); await p.until(`${title} === 'Запись прервалась'`);
  assert.equal((await p.js(stored)).rev, 1); ok('через минуту без ответа запись отменяется'); await p.close();

  p = await openTab(); await p.sensor(); await p.pose(0, 30); await p.gps(61 - 300 / 111195, 95, 45); await p.go();
  await p.until("document.getElementById('dial').dataset.mode === 'arrow'", 8000);
  await p.click('new-point'); await p.click('point-new'); await p.until(`${title}.includes('Запоминаю')`);
  await p.until("document.getElementById('save-text').textContent.includes('45 м')"); await p.js(`${hide(true)} ${hide(false)} return 1`); await p.until(`${title} === 'Запись прервалась'`);
  assert.equal((await p.js(stored)).rev, 1); ok('экран погас при слабом GPS: «Запись прервалась», ничего не записано');
  await p.click('save-main'); await p.until(`${title}.includes('Точность пока 45')`, 12000);
  await p.gps(61 - 900 / 111195, 95, 20); await p.click('save-alt'); await p.until(saved); await p.shot('14-rough-saved');
  const kept = (await p.js(stored)).car; assert.equal(kept.accuracy, 45); assert.ok(Math.abs(kept.lat - (61 - 300 / 111195)) < 1e-9); ok('«Сохранить всё равно» делает то, что написано, даже если GPS в этот миг изменился');
  assert.doesNotMatch(await p.js("document.getElementById('save-text').textContent"), /Можно идти/); await p.click('save-main');
  await p.gps(61 - 700 / 111195, 95, 5); await p.until("/неточно/.test(document.getElementById('status').textContent)"); await p.shot('15-rough-arrow'); ok('неточная точка: предупреждение остаётся на экране со стрелкой');

  // телефон медленно заканчивает запись, а человек нажимает дважды
  await p.js("const open = IDBDatabase.prototype.transaction; IDBDatabase.prototype.transaction = function (n, mode, o) { const tx = open.call(this, n, mode, o); if (mode === 'readwrite') Object.defineProperty(tx, 'oncomplete', { set(f) { tx.addEventListener('complete', () => setTimeout(f, 150)); } }); return tx; }; return 1");
  await p.click('new-point'); await p.click('point-restore'); await sleep(20); await p.click('point-restore'); await sleep(1200);
  assert.equal((await p.js(stored)).car.lat, 61); assert.equal(await p.js("document.getElementById('point-dialog').open"), false); ok('двойное нажатие «Вернуть прежнюю» возвращает один раз'); await p.close();

  p = await openTab({ before: "localStorage.removeItem('k-mashine-seen'); Storage.prototype.setItem = () => { throw new Error('нет места') }; IDBFactory.prototype.open = () => ({});" });
  await p.gps(...CAR, 2000); await p.go(); await p.until("!document.getElementById('greeting').hidden", 8000); await p.click('greeting-next'); assert.equal(await p.screen(), 'howto');
  await p.click('howto-next'); assert.equal(await p.screen(), 'find'); ok('база молчит и память полна: программа всё равно открывается и находит машину');
  await p.click('new-point'); await p.click('point-new'); await p.until(`${title}.includes('Точность пока')`, 12000);
  assert.equal(await p.js("document.getElementById('save-alt').textContent"), 'Как включить точное'); ok('погрешность 2 км: сохранить не предлагаем, объясняем, как включить точное место'); await p.close();
};

try {
  await permit('granted');
  await scenarios[part]();
  assert.deepEqual(errors.filter(e => !/ERR_CONNECTION_REFUSED|sw\.js/.test(e)), []); ok('ошибок в консоли нет');
} catch (e) { console.error('✖', e.message, errors); process.exitCode = 1; }
finally { ws.close(); browser.kill(); server.kill(); setTimeout(() => process.exit(), 300); }
