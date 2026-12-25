// Настоящие датчики телефона. Демо подставляет вместо них свои с теми же функциями.
export const realSensors = {
  hasGps: () => 'geolocation' in navigator,

  watchGps(onPosition, onError) {
    const id = navigator.geolocation.watchPosition(onPosition, onError, { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 });
    return () => navigator.geolocation.clearWatch(id);
  },

  watchCompass(onEvent) {
    // deviceorientationabsolute — Android; deviceorientation нужен iPhone.
    // Обычные относительные события отсеет readOrientation.
    const types = ['deviceorientationabsolute', 'deviceorientation'];
    types.forEach(t => addEventListener(t, onEvent));
    return () => types.forEach(t => removeEventListener(t, onEvent));
  },

  /** На iPhone компас включается только по нажатию. */
  compassNeedsTap: () => typeof globalThis.DeviceOrientationEvent?.requestPermission === 'function',
  async allowCompass() {
    if (!this.compassNeedsTap()) return true;
    try { return await DeviceOrientationEvent.requestPermission() === 'granted'; } catch { return false; }
  },

  screenAngle: () => screen.orientation?.angle ?? 0,
};
