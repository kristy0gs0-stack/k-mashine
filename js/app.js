import { distanceM, formatDistance, norm360, smoothAngle } from './geo.js';
import { declination, decimalYear } from './wmm.js';
import { CompassCheck, isCompassEvent, readOrientation, trueHeading } from './compass.js';
import { FixCollector, GOOD_ACCURACY_M, GpsTracker, isFresh } from './gps.js';
import { createStore, idbBackend, localBackend } from './storage.js';
import { realSensors } from './sensors.js';
import { decide } from './view.js';
import { createDemo } from './demo.js';
import { launchConfetti } from './confetti.js';

const $ = id => document.getElementById(id);
const isDemo = new URLSearchParams(location.search).get('demo') === '1';
const installed = matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches || navigator.standalone === true;
const SEEN_KEY = 'k-mashine-seen';
const COMPASS_WAIT_MS = 3000;
const ANSWER_WAIT_MS = 60000; // сколько ждём ответа про слабый GPS, прежде чем отменить запись
const USELESS_ACCURACY_M = 500;

const demo = isDemo ? createDemo() : null;
const sensors = demo?.sensors ?? realSensors;
const store = demo?.store ?? createStore([idbBackend(), localBackend()]);

let screenName = 'loading';
let car = null, previous = null;
let fix = null, geoDenied = false;
let tracker = new GpsTracker(), check = new CompassCheck();
let magnetic = null, compassPoor = false, compassStartedAt = 0, declin = 0;
let stopSensors = null, stopGps = null, gpsStartedAt = 0, gpsHeardAt = null;
let wasNear = false, shownAngle = null, lastFrame = 0;
let saving = null;

const setText = (el, text) => { if (el.textContent !== text) el.textContent = text; };
const setHidden = (el, hidden) => { if (el.hidden !== hidden) el.hidden = hidden; };
const meters = a => `${Math.max(1, Math.round(a))} м`;
const heading = () => magnetic === null ? null : trueHeading(magnetic, declin, sensors.screenAngle());

function show(name) {
  screenName = name;
  document.querySelectorAll('.screen').forEach(s => setHidden(s, s.id !== name));
  scrollTo(0, 0);
  tick();
}

// ---------- Датчики ----------

function startSensors() {
  stopSensors?.();
  stopSensors = null;
  if (document.hidden || !sensors.hasGps()) return;
  tracker = new GpsTracker();
  geoDenied = false; magnetic = null; compassPoor = false; compassStartedAt = Date.now();
  startGps();
  const stopCompass = sensors.watchCompass(onOrientation);
  stopSensors = () => { stopGps(); stopCompass(); };
}

function startGps() {
  stopGps?.();
  gpsStartedAt = Date.now(); gpsHeardAt = null;
  stopGps = sensors.watchGps(onPosition, onGpsError);
}

/** Показания шли и вдруг замолчали — просим телефон начать заново. Первый поиск спутников не прерываем. */
function reviveGps() {
  const now = Date.now();
  if (stopSensors && gpsHeardAt !== null && now - gpsHeardAt > 8000 && now - gpsStartedAt > 20000) startGps();
}

function onPosition(position) {
  const now = Date.now(), next = tracker.accept(position, now);
  gpsHeardAt = now;
  if (!next) return;
  geoDenied = false;
  fix = next;
  const year = Math.min(2035, Math.max(2025, decimalYear(now)));
  declin = declination(fix.lat, fix.lon, 0, year);
  if (!isFresh(fix, now)) return;
  check.add({ compass: heading(), course: fix.course, speed: fix.speed, at: now });
  if (saving?.state === 'collecting') saving.collector.add(fix);
}

function onGpsError(error) {
  if (error.code !== 1) return; // «пока не нашёл» — обычное дело, ждём дальше
  geoDenied = true;
  if (saving) { closeSaving(); openGeoHelp(); }
  tick();
}

function onOrientation(event) {
  const r = readOrientation(event);
  if (r) { magnetic = r.heading; compassPoor = r.poor; }
  else if (isCompassEvent(event)) magnetic = null; // старое направление не держим
}

// ---------- Экран не гаснет, пока видна стрелка ----------

let lock = null, lockBusy = false, lockRetryAt = 0;
async function keepAwake(want) {
  if (!want) { lock?.release().catch(() => {}); lock = null; return; }
  if (lock || lockBusy || document.hidden || !navigator.wakeLock || Date.now() < lockRetryAt) return;
  lockBusy = true;
  try {
    const got = await navigator.wakeLock.request('screen');
    got.addEventListener('release', () => { if (lock === got) lock = null; });
    lock = got;
  } catch { lockRetryAt = Date.now() + 5000; }
  lockBusy = false;
}

// ---------- Отрисовка ----------

function tick() {
  reviveGps();
  if (saving) tickSaving();
  if (screenName === 'home') renderHome();
  if ($('coords-dialog').open) renderCoords();
  keepAwake(screenName === 'find' || saving !== null);
}

function frame(t) {
  requestAnimationFrame(frame); // первой строкой: сбой в отрисовке не остановит экран навсегда
  if (screenName === 'find') renderFind(t);
  lastFrame = t;
}

function renderHome() {
  const value = $('home-accuracy'), hint = $('home-hint');
  setHidden($('home-geo'), !geoDenied && sensors.hasGps());
  if (geoDenied || !sensors.hasGps()) {
    setText(value, 'Нет доступа');
    setText(hint, 'Телефон не разрешает программе узнать место.');
  } else if (!isFresh(fix, Date.now())) {
    setText(value, 'Ищу GPS…');
    setText(hint, 'Под открытым небом это быстрее. Иногда нужна минута.');
  } else {
    const a = fix.accuracy;
    setText(value, meters(a));
    setText(hint, a <= 10 ? 'Отлично, можно запоминать.' : a <= GOOD_ACCURACY_M ? 'Хорошо, можно запоминать.'
      : a <= 500 ? 'Слабый сигнал. Подождите или выйдите на открытое место.'
      : 'Очень грубо. Проверьте, что для программы включено «Точное местоположение».');
  }
}

const SIDES = ['прямо', 'впереди справа', 'справа', 'сзади справа', 'сзади', 'сзади слева', 'слева', 'впереди слева'];

function ago(sec) {
  return sec < 90 ? `${Math.round(sec)} с назад` : sec < 5400 ? `${Math.round(sec / 60)} мин назад` : `${Math.round(sec / 3600)} ч назад`;
}

function renderFind(t) {
  const now = Date.now(), dial = $('dial');
  const suspect = magnetic !== null && (compassPoor || check.suspect);
  const v = decide({ car, fix, now, compass: heading(), compassSuspect: suspect, wasNear });
  if (v.mode === 'near') wasNear = true; else if (v.mode !== 'search') wasNear = false;

  let dialText = '', distance = '', status = '', warn = false, action = null;
  const roughCar = car.accuracy > GOOD_ACCURACY_M ? `Точку сохранили неточно, ошибка до ${formatDistance(car.accuracy)}.` : '';
  const farOff = 'Проверьте, что для программы включено «Точное местоположение».';

  if (geoDenied && v.mode === 'search') {
    dialText = 'Нет доступа к местоположению'; action = ['Как включить', openGeoHelp];
  } else if (v.mode === 'search') {
    dialText = 'Ищу GPS…';
    status = v.ageSec === null ? 'Под открытым небом это быстрее. Иногда нужна минута.'
      : `${v.ageSec < 0 ? 'Раньше' : ago(v.ageSec)} до машины было ${formatDistance(v.lastDistance)}. Сейчас данных нет.`;
  } else if (v.mode === 'near') {
    dialText = 'Машина рядом, посмотрите вокруг';
    if (roughCar) { status = `${roughCar} Машина может быть дальше.`; warn = true; }
  } else if (v.mode === 'imprecise') {
    dialText = 'GPS слишком неточный'; warn = true;
    status = `Ошибка до ${formatDistance(v.accuracy)}, направление не определить. ${v.accuracy > 500 ? farOff : 'Выйдите на открытое место.'}`;
  } else {
    distance = formatDistance(v.distance);
    if (v.mode === 'arrow') {
      if (v.source === 'course') {
        status = `${suspect ? 'Компас врёт. ' : ''}Стрелка по вашему движению, не по компасу. Идите прямо, телефон держите перед собой. ${roughCar}`;
        warn = suspect || !!roughCar;
      } else if (roughCar) {
        status = roughCar; warn = true;
      } else if (v.rough || v.accuracy > 50) {
        status = `Направление примерное: ошибка до ${formatDistance(Math.max(v.accuracy, car.accuracy))}.`; warn = true;
      }
    } else {
      const where = `Машина на ${compassPlace(v.bearing)}, азимут ${Math.round(v.bearing) % 360}°. ${roughCar}`;
      if (suspect) {
        dialText = 'Компас врёт'; warn = true;
        status = `Отойдите от машины и металла, покрутите телефон восьмёркой и пройдите 20 шагов прямо. ${where}`;
        action = ['Что делать', () => $('compass-dialog').showModal()];
      } else if (sensors.compassNeedsTap() && magnetic === null) {
        dialText = 'Компас выключен'; status = where;
        action = ['Включить компас', enableCompass];
      } else if (now - compassStartedAt < COMPASS_WAIT_MS) {
        dialText = 'Включаю компас…';
      } else {
        dialText = 'Компаса нет'; warn = true;
        status = `Пройдите 15 шагов прямо, и я покажу направление по движению. ${where}`;
      }
    }
  }

  if (dial.dataset.mode !== v.mode) dial.dataset.mode = v.mode;
  setText($('dial-text'), dialText);
  setText($('distance'), distance);
  setText($('status'), status);
  $('status').classList.toggle('warn', warn);
  setText($('gps'), isFresh(fix, now) ? `Точность GPS ${meters(fix.accuracy)}` : 'Ищу GPS…');
  setText($('saved'), `Сохранено ${when(car.savedAt)}`);
  const button = $('find-action');
  setHidden(button, !action);
  setHidden($('arrow-help'), !!action);
  if (action) { setText(button, action[0]); button.onclick = action[1]; }
  dial.setAttribute('aria-label', v.mode === 'arrow'
    ? `Машина ${SIDES[Math.round(v.angle / 45) % 8]}, ${distance}` : dialText);

  // Стрелка: плавно и коротким путём. Без свежих данных замирает и сереет.
  if (v.mode === 'arrow') {
    const fresh = shownAngle === null || dial.dataset.live !== '1';
    shownAngle = fresh ? v.angle : smoothAngle(shownAngle, v.angle, Math.max(0, t - lastFrame), 130);
    dial.dataset.live = '1';
    $('arrow').setAttribute('transform', `rotate(${shownAngle.toFixed(2)})`);
    $('north').setAttribute('transform', `rotate(${(shownAngle - v.bearing).toFixed(2)})`);
  } else {
    dial.dataset.live = '0';
    if (v.mode !== 'search') shownAngle = null;
    setHidden2($('arrow'), v.mode === 'search' && shownAngle === null);
  }
  if (v.mode === 'arrow') setHidden2($('arrow'), false);
}
// у SVG нет свойства hidden, только атрибут
const setHidden2 = (el, hide) => { if (el.hasAttribute('hidden') !== hide) el.toggleAttribute('hidden', hide); };

const PLACES = ['севере', 'северо-востоке', 'востоке', 'юго-востоке', 'юге', 'юго-западе', 'западе', 'северо-западе'];
const compassPlace = b => PLACES[Math.round(norm360(b) / 45) % 8];

function when(ms) {
  const d = new Date(ms), day = new Date(); day.setHours(0, 0, 0, 0);
  const time = d.toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' });
  if (ms >= +day) return `сегодня в ${time}`;
  if (ms >= +day - 86400000) return `вчера в ${time}`;
  return `${d.toLocaleDateString('ru', { day: 'numeric', month: 'long' })} в ${time}`;
}

async function enableCompass() {
  await sensors.allowCompass();
  startSensors();
}

// ---------- Запомнить машину ----------

const saveDialog = $('save-dialog');

function startSaving() {
  if (geoDenied || !sensors.hasGps()) return openGeoHelp();
  sensors.allowCompass(); // на iPhone разрешение можно спросить только по нажатию
  saving = { state: 'collecting', collector: new FixCollector(Date.now()) };
  if (!stopSensors) startSensors();
  if (!saveDialog.open) saveDialog.showModal();
  tick();
}

function closeSaving() {
  saving = null;
  if (saveDialog.open) saveDialog.close();
}

function tickSaving() {
  if (saving.state === 'collecting') {
    const s = saving.collector.status(Date.now());
    if (s === 'done') return void writePoint();
    if (s !== 'collecting') { saving.state = s; saving.askedAt = Date.now(); }
  } else if (saving.state === 'weak' && Date.now() - saving.askedAt > ANSWER_WAIT_MS) {
    saving.state = 'interrupted'; // человек мог уже уйти от машины, сами ничего не записываем
  }
  // Обратно не переключаемся, чтобы кнопки не прыгали под пальцем
  if (saving.state === 'weak' && isFresh(fix, Date.now()) && fix.accuracy <= GOOD_ACCURACY_M) saving.better = true;
  renderSaving();
}

const useless = () => saving.collector.best?.accuracy > USELESS_ACCURACY_M;

function renderSaving() {
  const best = saving.collector.best;
  const ui = {
    collecting: ['Запоминаю место…', `Постойте у машины несколько секунд.\n${best ? `Лучшая точность: ${meters(best.accuracy)}` : 'Жду GPS…'}`, null, 'Отмена'],
    weak: saving.better ? ['GPS стал точнее', 'Вы ещё у машины? Она пока не запомнена.', 'Да, запомнить здесь', useless() ? 'Как включить точное' : 'Сохранить всё равно']
      : useless() ? [`Точность пока ${formatDistance(best.accuracy)}`, 'С такой ошибкой машину не найти. Скорее всего, для программы выключено «Точное местоположение». Машина ещё не запомнена.', 'Подождать ещё', 'Как включить точное']
      : [`Точность пока ${best ? meters(best.accuracy) : ''}`, 'Это слабо: стрелка может привести мимо. Лучше подождать под открытым небом. Машина ещё не запомнена.', 'Подождать ещё', 'Сохранить всё равно'],
    nofix: ['GPS не отвечает', 'Машина ещё не запомнена. Выйдите под открытое небо и попробуйте снова.', 'Попробовать ещё', 'Отмена'],
    interrupted: ['Запись прервалась', 'Машина ещё не запомнена. Вернитесь к ней и начните заново.', 'Начать заново', 'Отмена'],
    writing: ['Записываю…', '', null, null],
    error: ['Точка не записалась', 'Машина не запомнена. Освободите место в телефоне и попробуйте снова. На всякий случай запомните место сами.', 'Попробовать ещё', 'Отмена'],
    ok: ['Машина запомнена', car?.accuracy > GOOD_ACCURACY_M
      ? `Но неточно: ошибка до ${meters(car.accuracy)}. Запомните место и сами: дорогу, поворот, приметы.`
      : `Проверено: точка записана в телефон.\nТочность ${car ? meters(car.accuracy) : ''}. Можно идти.`, 'Хорошо', null],
  }[saving.state];
  setText($('save-title'), ui[0]);
  setText($('save-text'), ui[1]);
  for (const [id, label] of [['save-main', ui[2]], ['save-alt', ui[3]]]) {
    setHidden($(id), !label);
    if (label) setText($(id), label);
  }
}

$('save-main').onclick = () => {
  if (saving?.state === 'weak' && !saving.better) { saving.collector.extend(Date.now(), 20000); saving.state = 'collecting'; tick(); }
  else if (saving?.state === 'ok') closeSaving();
  else startSaving();
};
// В окне про слабый GPS нижняя кнопка всегда означает одно и то же: первые, грубые показания у машины
$('save-alt').onclick = () => {
  if (saving?.state !== 'weak') return closeSaving();
  if (!useless()) return void writePoint();
  closeSaving(); openGeoHelp();
};
saveDialog.addEventListener('cancel', e => { if (saving?.state === 'writing') e.preventDefault(); });
saveDialog.addEventListener('close', () => { saving = null; });

async function writePoint() {
  const mine = saving, { lat, lon, accuracy } = mine.collector.best;
  mine.state = 'writing'; renderSaving();
  try {
    await store.saveCar({ lat, lon, accuracy, savedAt: Date.now() }); // внутри — запись и проверка чтением
    await reload();
    mine.state = 'ok';
    navigator.vibrate?.(200);
    navigator.storage?.persist?.().catch(() => {});
    show('find');
  } catch {
    mine.state = 'error';
    saving = mine; // об ошибке говорим, даже если окно успели закрыть
    if (!saveDialog.open) saveDialog.showModal();
  }
  if (saving === mine) renderSaving();
}

async function reload() {
  const s = await store.load();
  car = s.car; previous = s.previous;
  wasNear = false; shownAngle = null;
}

// ---------- Новая точка, координаты, справка ----------

function openPointDialog() {
  const far = isFresh(fix, Date.now()) ? `, до неё ${formatDistance(distanceM(fix, car))}` : '';
  setText($('point-text'), `Сейчас запомнена машина от ${whenShort(car.savedAt)}${far}. Новая точка займёт её место, а эту можно будет вернуть.`);
  setHidden($('point-restore'), !previous);
  if (previous) setText($('point-restore'), `Вернуть прежнюю, от ${whenShort(previous.savedAt)}`);
  $('point-dialog').showModal();
}
const whenShort = ms => new Date(ms).toLocaleString('ru', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

$('point-cancel').onclick = () => $('point-dialog').close();
$('point-new').onclick = () => { $('point-dialog').close(); startSaving(); };
$('point-restore').onclick = async () => {
  const button = $('point-restore');
  if (button.disabled) return; // второе нажатие поменяло бы точки обратно
  button.disabled = true;
  try { await store.restorePrevious(); await reload(); $('point-dialog').close(); }
  catch { setText($('point-text'), 'Не получилось вернуть точку. Попробуйте ещё раз.'); }
  button.disabled = false;
};

const pair = p => `${p.lat.toFixed(6)}, ${p.lon.toFixed(6)}`;
function coordsText() {
  const now = Date.now();
  const mine = !fix ? 'пока неизвестны' : `${pair(fix)}\n(точность ${meters(fix.accuracy)}${isFresh(fix, now) ? '' : `, устарели: ${ago((now - fix.measuredAt) / 1000)}`})`;
  return `Машина:\n${pair(car)}\n(точность ${meters(car.accuracy)}, ${whenShort(car.savedAt)})\n\nЯ:\n${mine}`;
}
const renderCoords = () => setText($('coords-text'), coordsText());

async function openCoords() {
  setText($('coords-status'), '');
  renderCoords();
  $('coords-dialog').showModal();
  const kept = await navigator.storage?.persisted?.().catch(() => false);
  setText($('coords-storage'), kept ? 'Телефон обещал не стирать точку сам.' : 'Не очищайте данные Chrome или Safari: вместе с ними сотрётся точка.');
}
$('coords-copy').onclick = async () => {
  let ok = false;
  try { await navigator.clipboard.writeText(coordsText()); ok = true; } catch {
    getSelection().selectAllChildren($('coords-text'));
    ok = document.execCommand('copy');
  }
  setText($('coords-status'), ok ? 'Скопировано' : 'Не получилось. Нажмите на текст и удерживайте, чтобы скопировать.');
};
$('coords-close').onclick = () => $('coords-dialog').close();
$('coords-help').onclick = () => { $('coords-dialog').close(); openGreeting(); };

function openGeoHelp() { if (!$('geo-dialog').open) $('geo-dialog').showModal(); }
$('geo-retry').onclick = () => { $('geo-dialog').close(); geoDenied = false; startSensors(); tick(); };
document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => b.closest('dialog').close());

$('remember').onclick = startSaving;
$('home-geo').onclick = openGeoHelp;
$('home-help').onclick = () => show('howto');
$('new-point').onclick = openPointDialog;
$('coords-button').onclick = openCoords;
$('arrow-help').onclick = () => $('compass-dialog').showModal();

// ---------- Первый запуск ----------

let stopConfetti = () => {};
async function openGreeting() {
  try {
    const r = await fetch('greeting.txt');
    if (r.ok) setText($('greeting-text'), (await r.text()).trim());
  } catch { /* останется заголовок «С Рождеством!» */ }
  show('greeting');
  stopConfetti();
  try { stopConfetti = launchConfetti(); } catch { /* без салюта, но с поздравлением */ }
}
$('greeting-next').onclick = () => {
  stopConfetti();
  try { if (installed && !isDemo) localStorage.setItem(SEEN_KEY, '1'); } catch { /* память полна: поздравление покажется ещё раз */ }
  show('howto');
};
$('howto-next').onclick = () => { sensors.allowCompass(); openMain(); };

function openMain() {
  show(car ? 'find' : 'home');
  startSensors();
}

let installPrompt = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; renderInstall(); });
addEventListener('appinstalled', () => { installPrompt = null; setHidden($('install-done'), false); renderInstall(); });
function renderInstall() {
  const ua = navigator.userAgent, done = !$('install-done').hidden;
  const iphone = /iPhone|iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1), android = /Android/.test(ua);
  setHidden($('install-button'), !installPrompt || done);
  setHidden($('install-android'), !android || !!installPrompt || done);
  setHidden($('install-iphone'), !iphone || done);
  setHidden($('install-desktop'), android || iphone);
}
$('install-button').onclick = async () => {
  const p = installPrompt; installPrompt = null;
  await p?.prompt();
  renderInstall();
};
$('install-skip').onclick = () => show('howto');

async function setupOffline() {
  const say = (text, cls) => document.querySelectorAll('[data-offline]').forEach(el => { setText(el, text); el.className = `offline ${cls}`; });
  if (!navigator.serviceWorker) return say('Этот браузер не сохранит программу для работы без интернета. Откройте её в Chrome или Safari.', 'failed');
  say('Сохраняю программу в телефон, не отключайте интернет…', '');
  try {
    const reg = await navigator.serviceWorker.register('sw.js');
    const worker = reg.installing;
    worker?.addEventListener('statechange', () => {
      if (worker.state === 'redundant' && !reg.active) say('Программа не сохранилась. Проверьте интернет и откройте её снова.', 'failed');
    });
  } catch {
    if (!navigator.serviceWorker.controller) say('Программа не сохранилась. Проверьте интернет и откройте её снова.', 'failed');
  }
  await navigator.serviceWorker.ready;
  say('Программа сохранена и откроется без интернета.', 'ready');
}

async function init() {
  if (demo) {
    document.body.classList.add('demo');
    setHidden($('demo-ribbon'), false);
    setHidden($('demo-panel'), false);
    demo.mount($('demo-panel'), {
      greeting: openGreeting,
      empty: async () => { await demo.reset(); await reload(); show('home'); },
    });
  }
  try { await reload(); } catch { return show('broken'); }
  if (demo || (car && !installed)) return openMain();
  if (!installed) { renderInstall(); return show('install'); }
  let seen = false;
  try { seen = localStorage.getItem(SEEN_KEY) === '1'; } catch { seen = car !== null; }
  if (!seen) return openGreeting();
  openMain();
}
$('broken-retry').onclick = init;

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    // Экран погас во время записи: хорошую точку сохраняем сразу, плохую не дописываем потом вдали от машины
    if (saving?.state === 'collecting' || saving?.state === 'weak') {
      if (saving.collector.best?.accuracy <= GOOD_ACCURACY_M) writePoint();
      else saving.state = 'interrupted';
    }
    stopSensors?.(); stopSensors = null;
  } else {
    if (['home', 'find'].includes(screenName)) startSensors();
    tick();
  }
});

setupOffline();
init();
setInterval(tick, 400);
requestAnimationFrame(frame);
