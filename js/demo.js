// Демо для компьютера: выдуманные координаты и «датчики», которыми управляют кнопками.
// Дальше данные идут через тот же код, что и на телефоне. Настоящая точка не трогается.
import { bearingDeg, distanceM, norm360 } from './geo.js';
import { declination, decimalYear } from './wmm.js';
import { createStore, memoryBackend } from './storage.js';

const CAR = { lat: 61, lon: 95 }; // выдуманное место в тайге
const move = (p, deg, m) => ({
  lat: p.lat + m * Math.cos(deg * Math.PI / 180) / 111195,
  lon: p.lon + m * Math.sin(deg * Math.PI / 180) / (111195 * Math.cos(p.lat * Math.PI / 180)),
});

export function createDemo() {
  const start = move(CAR, 235, 420);
  const s = { me: { ...start }, turn: 0, tilt: 30, walk: false, noGps: false, weak: false, lie: false, noCompass: false, denied: false };
  let backend = memoryBackend({ v: 1, rev: 1, car: { ...CAR, accuracy: 6, savedAt: Date.now() - 2 * 3600000 }, previous: null });
  const inner = () => createStore([backend]);
  const store = { load: () => inner().load(), saveCar: p => inner().saveCar(p), restorePrevious: () => inner().restorePrevious() };

  const sensors = {
    hasGps: () => true,
    compassNeedsTap: () => false,
    allowCompass: async () => true,
    screenAngle: () => 0,
    watchGps(onPosition, onError) {
      const send = () => {
        if (s.denied) return onError({ code: 1 });
        if (s.walk) {
          const left = distanceM(s.me, CAR);
          s.me = move(s.me, s.turn, Math.min(8, Math.max(left, 1)));
        }
        if (s.noGps) return;
        onPosition({ timestamp: Date.now(), coords: {
          latitude: s.me.lat, longitude: s.me.lon, accuracy: s.weak ? 45 : 6,
          heading: s.walk ? s.turn : null, speed: s.walk ? 1.4 : 0 } });
      };
      const id = setInterval(send, 1000); setTimeout(send, 50);
      return () => clearInterval(id);
    },
    watchCompass(onEvent) {
      const id = setInterval(() => {
        const decl = declination(s.me.lat, s.me.lon, 0, decimalYear(Date.now()));
        const magnetic = s.turn - decl + (s.lie ? 110 : 0);
        onEvent({ type: 'deviceorientationabsolute', absolute: true, beta: s.noCompass ? null : s.tilt, gamma: 0, alpha: s.noCompass ? null : norm360(-magnetic) });
      }, 50);
      return () => clearInterval(id);
    },
  };

  function mount(panel, actions) {
    const slider = (label, key, min, max) => {
      const l = document.createElement('label'), i = document.createElement('input'), t = document.createElement('span');
      Object.assign(i, { type: 'range', min, max, value: s[key] });
      i.dataset.key = key;
      const upd = () => { t.textContent = `${label}: ${s[key]}°`; };
      i.oninput = () => { s[key] = Number(i.value); upd(); };
      upd(); l.append(t, i); panel.append(l);
      return () => { i.value = s[key]; upd(); };
    };
    const button = (label, fn) => {
      const b = document.createElement('button'); b.textContent = label; b.onclick = () => fn(b); panel.append(b); return b;
    };
    const toggle = (label, key) => {
      const b = button(label, () => { s[key] = !s[key]; b.setAttribute('aria-pressed', s[key]); });
      b.setAttribute('aria-pressed', 'false');
    };
    const syncTurn = slider('Повернуть телефон', 'turn', 0, 359);
    slider('Наклонить к лицу', 'tilt', 0, 100);
    button('Повернуться к машине', () => { s.turn = Math.round(bearingDeg(s.me, CAR)) % 360; syncTurn(); });
    toggle('Идти вперёд', 'walk');
    toggle('GPS пропал', 'noGps');
    toggle('GPS слабый, 45 м', 'weak');
    toggle('Компас врёт', 'lie');
    toggle('Компаса нет', 'noCompass');
    button('Вернуться на 420 м', () => { s.me = { ...start }; });
    button('Показать поздравление', actions.greeting);
    button('Экран без точки', actions.empty);
  }

  return { sensors, store, mount, reset: async () => { backend = memoryBackend(); } };
}
