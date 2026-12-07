export class AtmosphereEffects {
  constructor(root = document.body) { this.root = root; this.enabled = true; this.reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || false; this.layer = document.querySelector('#weatherEffects'); }
  setWeather(type = 'clear', isNight = false) { this.root.dataset.weather = type; this.root.classList.toggle('weather-night', Boolean(isNight)); if (this.layer) this.layer.dataset.weather = type; }
  setEnabled(enabled) { this.enabled = Boolean(enabled); this.root.classList.toggle('animations-off', !this.enabled); }
  setReduceMotion(enabled) { this.reduceMotion = Boolean(enabled); this.root.classList.toggle('reduce-motion', this.reduceMotion); }
  sync({ type, isNight, enabled = this.enabled, reduceMotion = this.reduceMotion } = {}) { this.setWeather(type, isNight); this.setEnabled(enabled); this.setReduceMotion(reduceMotion); }
}
export function weatherTypeFromCode(code, isDay = true) { const c = Number(code); if ((c === 0 || c === 1) && !isDay) return 'clear-night'; if (c === 0 || c === 1) return 'clear'; if (c === 2 || c === 3) return 'cloudy'; if (c === 45 || c === 48) return 'fog'; if ([51,53,55,56,57,61,63,65,66,67,80,81,82].includes(c)) return 'rain'; if ([71,73,75,77,85,86].includes(c)) return 'snow'; if ([95,96,99].includes(c)) return 'storm'; return 'cloudy'; }
