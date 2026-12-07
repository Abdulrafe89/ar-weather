const SETTINGS_KEY = 'ar-weather-settings-v1';

export const DEFAULT_SETTINGS = Object.freeze({
  automaticLocation: true,
  wallpaperSync: true,
  animations: true,
  batterySaving: false,
  reduceMotion: false,
  clock24Hour: false,
  lightAppearance: false
});

export function readSettings() {
  try { return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') }; } catch (_) { return { ...DEFAULT_SETTINGS }; }
}

export function writeSettings(next) {
  const value = { ...DEFAULT_SETTINGS, ...next };
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(value)); } catch (_) {}
  return value;
}

export function updateSetting(key, value) { return writeSettings({ ...readSettings(), [key]: value }); }
