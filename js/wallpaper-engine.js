import { DEFAULT_TIMELINE_MARKERS, mapLocalTimeToVideo, timeParts, wallpaperPhase } from './time-sync.js';

const CALIBRATION_KEY = 'ar-weather-wallpaper-calibration-v3';
function readCalibration(fallback) {
  try {
    const value = JSON.parse(localStorage.getItem(CALIBRATION_KEY) || 'null');
    if (value?.markers && Object.values(value.markers).every(item => Number.isFinite(Number(item)))) return { markers: { ...fallback, ...value.markers }, configured: true };
  } catch (_) {}
  return { markers: { ...fallback }, configured: false };
}

export class WallpaperEngine {
  constructor(video, { markers = DEFAULT_TIMELINE_MARKERS, interval = 30000 } = {}) { this.video = video; const calibration = readCalibration({ ...DEFAULT_TIMELINE_MARKERS, ...markers }); this.markers = calibration.markers; this.calibrationConfigured = calibration.configured; this.interval = interval; this.duration = 0; this.timezone = Intl.DateTimeFormat().resolvedOptions().timeZone; this.sunrise = null; this.sunset = null; this.dailySolar = {}; this.enabled = true; this.initialized = false; this.reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || false; this.lastTarget = -1; this.timer = 0; this.boundVisibility = () => { if (document.hidden) this.pauseWallpaper(); else { this.resumeWallpaper(); this.synchronizeWallpaper(true); } }; this.boundMetadata = () => { this.duration = Number(this.video?.duration) || 0; this.synchronizeWallpaper(true); }; }
  initializeWallpaper() { if (!this.video) return this; if (this.initialized) { this.resumeWallpaper(); return this; } this.initialized = true; this.video.addEventListener('loadedmetadata', this.boundMetadata); this.video.addEventListener('durationchange', this.boundMetadata); document.addEventListener('visibilitychange', this.boundVisibility); this.video.muted = true; this.video.playsInline = true; this.video.preload = 'metadata'; this.video.pause(); if (this.video.readyState >= 1) this.boundMetadata(); this.resumeWallpaper(); return this; }
  synchronizeWallpaper(force = false) { const phase = wallpaperPhase({ now: new Date(), timezone: this.timezone, sunrise: this.sunrise, sunset: this.sunset }); for (const name of ['dawn', 'day', 'evening', 'night']) document.body.classList.toggle(`wallpaper-${name}`, phase === name); if (!this.video || !this.enabled || !this.duration) return 0; const target = mapLocalTimeToVideo({ now: new Date(), timezone: this.timezone, sunrise: this.sunrise, sunset: this.sunset, duration: this.duration, markers: this.markers }); if (!force && Math.abs(target - this.lastTarget) < 0.08) return target; this.lastTarget = target; try { if (this.reduceMotion || force || Math.abs(target - this.video.currentTime) > 0.2) this.video.currentTime = Math.max(0, Math.min(this.duration - 0.05, target)); } catch (_) {} return target; }
  updateWallpaperTime(force = false) { const parts = timeParts(new Date(), this.timezone); const localDate = [parts.year, String(parts.month).padStart(2, '0'), String(parts.day).padStart(2, '0')].join('-'); const solar = this.dailySolar[localDate]; if (solar && (solar.sunrise !== this.sunrise || solar.sunset !== this.sunset)) { this.sunrise = solar.sunrise; this.sunset = solar.sunset; force = true; } return this.synchronizeWallpaper(force); }
  updateWallpaperWeather(weather = {}, location = {}) { const daily = weather.daily || {}; const current = weather.current || {}; this.dailySolar = (daily.time || []).reduce((all, date, index) => { all[date] = { sunrise: daily.sunrise?.[index], sunset: daily.sunset?.[index] }; return all; }, {}); const index = Math.max(0, (daily.time || []).indexOf(String(current.time || '').slice(0, 10))); this.setSelectedLocation({ timezone: weather.timezone || location.timezone, sunrise: daily.sunrise?.[index] || daily.sunrise?.[0], sunset: daily.sunset?.[index] || daily.sunset?.[0] }); }
  setSelectedLocation({ timezone, sunrise, sunset } = {}) { if (timezone) this.timezone = timezone; if (sunrise) this.sunrise = sunrise; if (sunset) this.sunset = sunset; return this.synchronizeWallpaper(true); }
  setTimelineMarkers(markers = {}, { persist = true } = {}) { const next = { ...this.markers, ...markers }; const keys = ['sunrise', 'morning', 'afternoon', 'goldenHour', 'sunset', 'night']; const valid = keys.every(key => Number.isFinite(Number(next[key])) && Number(next[key]) >= 0 && Number(next[key]) <= 1) && keys.every((key, index) => index === 0 || Number(next[key]) >= Number(next[keys[index - 1]])); if (!valid) throw new Error('Timeline markers must be ordered from sunrise to night and remain between 0 and 1.'); this.markers = next; this.calibrationConfigured = true; if (persist) { try { localStorage.setItem(CALIBRATION_KEY, JSON.stringify({ markers: next, calibratedAt: new Date().toISOString() })); } catch (_) {} } return this.synchronizeWallpaper(true); }
  getTimelineMarkers() { return { ...this.markers }; }
  isCalibrated() { return this.calibrationConfigured; }
  resetTimelineCalibration() { try { localStorage.removeItem(CALIBRATION_KEY); } catch (_) {} this.markers = { ...DEFAULT_TIMELINE_MARKERS }; this.calibrationConfigured = false; return this.synchronizeWallpaper(true); }
  setEnabled(value) { this.enabled = Boolean(value); if (this.enabled) this.synchronizeWallpaper(true); }
  setReduceMotion(value) { this.reduceMotion = Boolean(value); }
  pauseWallpaper() { this.stop(); this.video?.pause(); }
  resumeWallpaper() { if (!this.video || document.hidden) return; this.synchronizeWallpaper(true); this.start(); }
  start() { if (!this.timer && !document.hidden) this.timer = window.setInterval(() => this.updateWallpaperTime(), this.interval); }
  stop() { if (this.timer) { window.clearInterval(this.timer); this.timer = 0; } }
  destroy() { this.stop(); document.removeEventListener('visibilitychange', this.boundVisibility); this.video?.removeEventListener('loadedmetadata', this.boundMetadata); this.video?.removeEventListener('durationchange', this.boundMetadata); }
}
export function initializeWallpaper(video, options) { return new WallpaperEngine(video, options).initializeWallpaper(); }
