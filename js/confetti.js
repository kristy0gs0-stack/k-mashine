// Салют из конфетти для поздравления. Рисует сам, без библиотек, и убирает за собой.
export const LIFE_S = 6;
const COLORS = ['#ffd92e', '#ff8a66', '#f4f8f2', '#5fc78d', '#7fc4ff'];
const between = (a, b) => a + Math.random() * (b - a);

/** Один залп: две хлопушки по краям экрана, обе стреляют вверх и к середине. */
export function makeBurst(w, h, count = 80) {
  return Array.from({ length: count }, (_, i) => {
    const left = i % 2 === 0, angle = between(58, 84) * Math.PI / 180, speed = h * between(1.1, 2);
    return {
      x: left ? 0 : w, y: h * 0.8,
      vx: Math.cos(angle) * speed * (left ? 1 : -1), vy: -Math.sin(angle) * speed,
      size: between(7, 13), color: COLORS[i % COLORS.length],
      turn: between(0, 6.28), spin: between(-7, 7), flip: between(0, 6.28), flipSpeed: between(5, 11),
    };
  });
}

/** Полёт с торможением о воздух: быстро вверх, медленно вниз. */
export function move(p, dt, h) {
  const drag = Math.exp(-1.6 * dt);
  p.vx *= drag; p.vy = p.vy * drag + h * 1.05 * dt;
  p.x += p.vx * dt; p.y += p.vy * dt;
  p.turn += p.spin * dt; p.flip += p.flipSpeed * dt;
}

/** Запускает два залпа. Возвращает функцию, которая прекращает салют раньше времени. */
export function launchConfetti() {
  // Если в телефоне отключены анимации, салюта не будет
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return () => {};
  const canvas = document.createElement('canvas'), g = canvas.getContext('2d');
  const w = innerWidth, h = innerHeight, k = Math.min(devicePixelRatio || 1, 2);
  canvas.width = w * k; canvas.height = h * k; canvas.className = 'confetti'; canvas.setAttribute('aria-hidden', 'true');
  document.body.append(canvas); g.scale(k, k);

  const bursts = [{ at: 0.25, bits: makeBurst(w, h) }, { at: 1, bits: makeBurst(w, h) }];
  let time = 0, last = null, request;
  const stop = () => { cancelAnimationFrame(request); canvas.remove(); };
  const frame = now => {
    const dt = last === null ? 0 : Math.min((now - last) / 1000, 0.05);
    last = now; time += dt;
    if (time > LIFE_S + 1) return stop();
    request = requestAnimationFrame(frame);
    g.clearRect(0, 0, w, h);
    let flying = false;
    for (const { at, bits } of bursts) for (const p of bits) {
      if (time >= at) move(p, dt, h);
      if (p.y > h + 20) continue;
      flying = true;
      if (time < at) continue;
      g.save(); g.translate(p.x, p.y); g.rotate(p.turn); g.scale(1, Math.cos(p.flip));
      g.fillStyle = p.color; g.fillRect(-p.size / 2, -p.size / 3, p.size, p.size / 1.5); g.restore();
    }
    if (!flying) stop();
  };
  request = requestAnimationFrame(frame);
  return stop;
}
