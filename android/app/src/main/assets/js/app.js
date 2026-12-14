import { WallpaperEngine } from './wallpaper-engine.js';
import { AtmosphereEffects, weatherTypeFromCode } from './animations.js';
import { formatTimeForZone, localMinute, minutesFromISO, timeParts } from './time-sync.js';
import * as weatherApi from './weather-api.js';
import * as locationApi from './location.js';
import * as forecastApi from './forecast.js';
import * as settingsApi from './settings.js';

const video = document.querySelector('#wallpaperVideo');
const wallpaper = new WallpaperEngine(video).initializeWallpaper();
const atmosphere = new AtmosphereEffects();
const PREFS_KEY = 'ar-weather-prefs-v2';
let preferences = settingsApi.readSettings();
try { preferences = { ...preferences, ...JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') }; } catch (_) {}
wallpaper.interval = preferences.batterySaving ? 60000 : 30000;

window.ARWeatherModules = { weatherApi, locationApi, forecastApi, settingsApi, wallpaper, atmosphere, preferences };
window.initializeWallpaper = () => wallpaper.initializeWallpaper();
window.synchronizeWallpaper = force => wallpaper.synchronizeWallpaper(force);
window.updateWallpaperTime = force => wallpaper.updateWallpaperTime(force);
window.updateWallpaperWeather = (weather, location) => wallpaper.updateWallpaperWeather(weather, location);
window.setSelectedLocation = location => wallpaper.setSelectedLocation(location);
window.pauseWallpaper = () => wallpaper.pauseWallpaper();
window.resumeWallpaper = () => wallpaper.resumeWallpaper();
window.setWallpaperTimeline = markers => wallpaper.setTimelineMarkers(markers);
window.getWallpaperTimeline = () => wallpaper.getTimelineMarkers();
window.isWallpaperCalibrated = () => wallpaper.isCalibrated();
window.resetWallpaperTimeline = () => wallpaper.resetTimelineCalibration();

window.addEventListener('ar-weather:update', event => {
  const { location, weather } = event.detail || {};
  if (!weather) return;
  wallpaper.updateWallpaperWeather(weather, location || {});
  const daily = weather.daily || {};
  const current = weather.current || {};
  const parts = timeParts(new Date(), weather.timezone || location?.timezone);
  const localDate = `${parts.year}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
  const foundDayIndex = (daily.time || []).indexOf(localDate);
  const dayIndex = foundDayIndex >= 0 ? foundDayIndex : 0;
  const nativeBridge = window.ArWeatherWallpaper;
  try { nativeBridge?.updateWeather?.(weather.timezone || location?.timezone || '', daily.sunrise?.[dayIndex] || daily.sunrise?.[0] || '', daily.sunset?.[dayIndex] || daily.sunset?.[0] || ''); } catch (_) {}
  const timezone = weather.timezone || location?.timezone;
  const sunriseMinute = minutesFromISO(daily.sunrise?.[dayIndex] || daily.sunrise?.[0]);
  const sunsetMinute = minutesFromISO(daily.sunset?.[dayIndex] || daily.sunset?.[0]);
  const nowMinute = localMinute(new Date(), timezone);
  const isNight = sunriseMinute !== null && sunsetMinute !== null
    ? nowMinute < sunriseMinute || nowMinute >= sunsetMinute
    : Number(current.is_day) === 0;
  atmosphere.sync({ type: weatherTypeFromCode(current.weather_code, !isNight), isNight, enabled: preferences.animations !== false, reduceMotion: preferences.reduceMotion === true });
  document.documentElement.style.setProperty('--local-time', `'${formatTimeForZone(new Date(), timezone)}'`);
});

window.addEventListener('ar-weather:preferences', event => {
  preferences = { ...preferences, ...(event.detail || {}) };
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(preferences)); } catch (_) {}
  wallpaper.setEnabled(preferences.wallpaperSync !== false);
  wallpaper.setReduceMotion(preferences.reduceMotion === true);
  atmosphere.setEnabled(preferences.animations !== false);
  atmosphere.setReduceMotion(preferences.reduceMotion === true);
});

window.setARWeatherPreference = (key, value) => window.dispatchEvent(new CustomEvent('ar-weather:preferences', { detail: { [key]: value } }));

import('../app.js');
