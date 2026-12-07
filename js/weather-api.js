const FORECAST_ENDPOINT = 'https://api.open-meteo.com/v1/forecast';
const GEOCODING_ENDPOINT = 'https://geocoding-api.open-meteo.com/v1/search';
const AIR_ENDPOINT = 'https://air-quality-api.open-meteo.com/v1/air-quality';

export const WEATHER_FIELDS = {
  current: 'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,rain,showers,snowfall,weather_code,cloud_cover,pressure_msl,surface_pressure,wind_speed_10m,wind_direction_10m,wind_gusts_10m,visibility,uv_index',
  hourly: 'temperature_2m,relative_humidity_2m,apparent_temperature,precipitation_probability,precipitation,weather_code,wind_speed_10m,wind_direction_10m,visibility,uv_index,dew_point_2m',
  daily: 'weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,uv_index_max,precipitation_probability_max,wind_speed_10m_max,wind_direction_10m_dominant'
};

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

export async function requestJSON(url, { signal, timeout = 14000, retries = 2, cache = 'no-cache', headers = {} } = {}) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const controller = new AbortController();
    const relayAbort = () => controller.abort();
    const timer = window.setTimeout(() => controller.abort(), timeout);
    try {
      if (signal?.aborted) throw new DOMException('Request aborted', 'AbortError');
      signal?.addEventListener('abort', relayAbort, { once: true });
      const response = await fetch(url, { mode: 'cors', cache, signal: controller.signal, headers });
      if (!response.ok) throw new Error(`Request failed (${response.status})`);
      return await response.json();
    } catch (error) {
      lastError = error;
      if (error.name === 'AbortError' || attempt === retries) throw error;
      await sleep(Math.min(1200, 250 * (attempt + 1)));
    } finally {
      window.clearTimeout(timer);
      signal?.removeEventListener('abort', relayAbort);
    }
  }
  throw lastError || new Error('Request failed');
}

export function buildForecastURL(location, { unit = 'celsius', days = 7 } = {}) {
  const url = new URL(FORECAST_ENDPOINT);
  url.search = new URLSearchParams({
    latitude: String(location.latitude), longitude: String(location.longitude),
    current: WEATHER_FIELDS.current, hourly: WEATHER_FIELDS.hourly, daily: WEATHER_FIELDS.daily,
    forecast_days: String(days), forecast_hours: '168', timezone: 'auto', wind_speed_unit: 'kmh', temperature_unit: unit
  }).toString();
  return url;
}

export async function fetchWeather(location, options = {}) { return requestJSON(buildForecastURL(location, options), options); }

export async function fetchAirQuality(location, options = {}) {
  const url = new URL(AIR_ENDPOINT);
  url.search = new URLSearchParams({ latitude: String(location.latitude), longitude: String(location.longitude), current: 'european_aqi,us_aqi,pm2_5,pm10,ozone,nitrogen_dioxide', timezone: 'auto', forecast_days: '1' }).toString();
  return requestJSON(url, options);
}

export async function searchCities(query, { count = 8, signal } = {}) {
  const url = new URL(GEOCODING_ENDPOINT);
  url.search = new URLSearchParams({ name: query.trim(), count: String(count), language: 'en', format: 'json' }).toString();
  const data = await requestJSON(url, { signal, timeout: 10000, retries: 1 });
  return data.results || [];
}

export function conditionFromCode(code, isDay = true) {
  const c = Number(code);
  if (c === 0 || c === 1) return { type: 'clear', label: isDay ? 'Clear sky' : 'Clear night' };
  if (c === 2 || c === 3) return { type: 'cloudy', label: c === 2 ? 'Partly cloudy' : 'Overcast' };
  if (c === 45 || c === 48) return { type: 'fog', label: 'Fog' };
  if ([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82].includes(c)) return { type: 'rain', label: 'Rain' };
  if ([71, 73, 75, 77, 85, 86].includes(c)) return { type: 'snow', label: 'Snow' };
  if ([95, 96, 99].includes(c)) return { type: 'storm', label: 'Thunderstorm' };
  return { type: 'cloudy', label: 'Conditions unavailable' };
}

export function weatherCacheKey(location, unit = 'celsius') { return `ar-weather-live:${unit}:${Number(location.latitude).toFixed(3)}:${Number(location.longitude).toFixed(3)}`; }
export function readWeatherCache(location, unit = 'celsius', maxAge = 30 * 60 * 1000) {
  try { const value = JSON.parse(localStorage.getItem(weatherCacheKey(location, unit)) || 'null'); return value?.savedAt && Date.now() - value.savedAt <= maxAge ? value : null; } catch (_) { return null; }
}
export function writeWeatherCache(location, payload, unit = 'celsius') {
  try { localStorage.setItem(weatherCacheKey(location, unit), JSON.stringify({ ...payload, savedAt: Date.now() })); } catch (_) {}
}
