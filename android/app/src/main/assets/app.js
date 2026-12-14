(() => {
  'use strict';

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const LAUNCH_STARTED_AT = performance.now();
  const RADAR_METADATA_URL = 'https://api.rainviewer.com/public/weather-maps.json';
  const RADAR_TILE_COLOR = 2; // RainViewer Universal Blue; public feed needs no API key.
  const CARTO_BASEMAP_KEY = 'cb1_5kjp_1_9c8174f95ddbddf1f3df6e59'; // CARTO public basemap client key.
  const CACHE_KEY = 'ar-weather-cache-v1';
  const PREF_KEY = 'ar-weather-prefs-v1';
  const CURRENT_FIELDS = 'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,rain,showers,snowfall,weather_code,cloud_cover,pressure_msl,surface_pressure,wind_speed_10m,wind_direction_10m,wind_gusts_10m,visibility,uv_index';
  const HOURLY_FIELDS = 'temperature_2m,relative_humidity_2m,apparent_temperature,precipitation_probability,precipitation,weather_code,wind_speed_10m,wind_direction_10m,visibility,uv_index,dew_point_2m';
  const DAILY_FIELDS = 'weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,uv_index_max,precipitation_probability_max,wind_speed_10m_max,wind_direction_10m_dominant';
  const UP_RIGHT_ARROW = '<svg class="ui-arrow ui-arrow-up-right" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 17 17 7M7 7h10v10"/></svg>';
  const RAIN_ARROW = '<svg class="ui-arrow ui-arrow-rain" viewBox="0 0 24 24" aria-hidden="true"><path d="m7 7 10 10m0-7v7h-7"/></svg>';
  const isLowMemory = (navigator.deviceMemory && navigator.deviceMemory <= 6) || (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 6);
  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isMobileGPU = window.matchMedia('(max-width: 760px)').matches || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  const sunRayGeometry = Array.from({ length: 12 }, (_, i) => { const angle = Math.PI * 2 * i / 12; return { x: Math.cos(angle), y: Math.sin(angle), length: i % 2 ? 1.62 : 1.72 }; });

  const state = {
    location: null,
    weather: null,
    air: null,
    alerts: null,
    unit: 'celsius',
    updatedAt: null,
    fromCache: false,
    view: 'today',
    loading: false,
    locationIntent: 0,
    searchTimer: null,
    searchVersion: 0,
    requestController: null,
    refreshTimer: null,
    clockTimer: null,
    radarFrames: [],
    radarHost: '',
    radarIndex: -1,
    radarPlaying: false,
    radarTimer: null,
    radarZoom: 6,
    mapCenter: { lat: 20, lon: 0 },
    mapDragging: null,
    tileCache: new Map(),
    mapSize: { width: 0, height: 0, dpr: 1 },
    radarFetchTime: 0,
    mapDrawRaf: 0,
    sky: { particles: [], clouds: [], raf: 0, frame: 0, last: 0, lastRafTime: 0, frameAccumulator: 0, slowFrames: 0, quality: isLowMemory ? 0.62 : 1, type: 'empty', night: false, lastLightning: 0, lightningUntil: 0, context: null, width: 0, height: 0, dpr: 1, palette: null, backgroundGradient: null, atmosphericGradient: null, horizonBackGradient: null, horizonFrontGradient: null, sunGlowGradient: null, sunDiskGradient: null, moonGlowGradient: null, fogTexture: null }
  };
  const SETTINGS_KEY = 'ar-weather-settings-v1';
  const settings = { automaticLocation: true, wallpaperSync: true, animations: true, batterySaving: false, reduceMotion: prefersReducedMotion, clock24Hour: false, lightAppearance: false };
  try { Object.assign(settings, JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}')); } catch (_) {}
  document.body.classList.toggle('light-mode', settings.lightAppearance);

  try {
    const prefs = JSON.parse(localStorage.getItem(PREF_KEY) || '{}');
    state.unit = prefs.unit === 'fahrenheit' ? 'fahrenheit' : 'celsius';
  } catch (_) {}
  document.body.classList.toggle('unit-celsius', state.unit === 'celsius');
  document.body.classList.toggle('unit-fahrenheit', state.unit === 'fahrenheit');

  function dismissLaunchScreen() {
    const splash = $('#launchScreen');
    if (!splash || splash.dataset.dismissScheduled === 'true') return;
    splash.dataset.dismissScheduled = 'true';
    const minDuration = 1100;
    window.setTimeout(() => {
      splash.classList.add('is-leaving');
      window.setTimeout(() => splash.remove(), 700);
    }, Math.max(0, minDuration - (performance.now() - LAUNCH_STARTED_AT)));
  }
  function safeText(value) {
    return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  }
  function safeHttpsUrl(value, fallback = 'https://www.weather.gov/') {
    try { const url = new URL(String(value || fallback), fallback); return url.protocol === 'https:' ? safeText(url.href) : fallback; } catch (_) { return fallback; }
  }
  function numberOrNull(value) { if (value === null || value === undefined || value === '') return null; const n = Number(value); return Number.isFinite(n) ? n : null; }
  function displayNumber(value, digits = 0) {
    const n = numberOrNull(value);
    return n === null ? '—' : n.toLocaleString(undefined, { maximumFractionDigits: digits, minimumFractionDigits: digits });
  }
  function temperature(value) { return displayNumber(value); }
  function unitMark() { return state.unit === 'fahrenheit' ? '°F' : '°C'; }
  function getCache() {
    try { return JSON.parse(localStorage.getItem(CACHE_KEY) || 'null'); } catch (_) { return null; }
  }
  function saveCache() {
    if (!state.weather || !state.location) return;
    const cache = { location: state.location, weather: state.weather, air: state.air, alerts: state.alerts, unit: state.unit, updatedAt: state.updatedAt };
    if (cache.alerts?.status === 'loading') cache.alerts = null;
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(cache)); } catch (_) { toast('Offline storage is full. Weather will still work while online.', 'error'); }
    syncWallpaperLocation();
  }
  function syncWallpaperLocation() {
    const bridge = window.ArWeatherWallpaper;
    if (!bridge || !state.location) return;
    const latitude = numberOrNull(state.location.latitude), longitude = numberOrNull(state.location.longitude);
    if (latitude === null || longitude === null) return;
    const timezone = state.weather?.timezone || state.location.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
    try { bridge.updateLocation(latitude, longitude, timezone); } catch (_) {}
  }
  function toast(message, kind = '', duration = 3600) {
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    el.textContent = message;
    $('#toastRegion').append(el);
    window.setTimeout(() => el.remove(), duration);
  }
  function formatLocalTime(iso) {
    if (!iso) return '—';
    const match = String(iso).match(/T(\d{2}):(\d{2})/);
    if (!match) return '—';
    const date = new Date(Date.UTC(2020, 0, 1, Number(match[1]), Number(match[2])));
    return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }).format(date);
  }
  function formatLocalDate(iso, options = {}) {
    if (!iso) return '—';
    const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return '—';
    const date = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12));
    return new Intl.DateTimeFormat(undefined, { timeZone: 'UTC', ...options }).format(date);
  }
  function locationNow() {
    const timezone = state.weather?.timezone || state.location?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
    try {
      return new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: !settings.clock24Hour, timeZone: timezone, timeZoneName: 'short' }).format(new Date());
    } catch (_) { return new Date().toLocaleString(); }
  }
  function cardinal(degrees) {
    const d = numberOrNull(degrees);
    if (d === null) return '—';
    return ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'][Math.round((((d % 360) + 360) % 360) / 22.5) % 16];
  }
  function weatherInfo(code, isDay = true) {
    const c = Number(code);
    let title = 'Conditions unavailable';
    let type = 'cloudy';
    let iconType = 'cloudy';
    if (c === 0) { title = isDay ? 'Clear sky' : 'Clear night'; type = 'sunny'; iconType = isDay ? 'sunny' : 'night'; }
    else if (c === 1) { title = isDay ? 'Mainly clear' : 'Mostly clear'; type = 'sunny'; iconType = isDay ? 'sunny' : 'night'; }
    else if (c === 2) { title = 'Partly cloudy'; type = 'cloudy'; iconType = 'cloudy'; }
    else if (c === 3) { title = 'Overcast'; type = 'cloudy'; iconType = 'cloudy'; }
    else if (c === 45 || c === 48) { title = c === 45 ? 'Fog' : 'Rime fog'; type = 'fog'; iconType = 'foggy'; }
    else if ([51, 53, 55, 56, 57].includes(c)) { title = c < 56 ? 'Drizzle' : 'Freezing drizzle'; type = 'rain'; iconType = 'rainy'; }
    else if ([61, 63, 65, 66, 67, 80, 81, 82].includes(c)) { title = c >= 80 ? 'Rain showers' : c >= 66 ? 'Freezing rain' : 'Rain'; type = 'rain'; iconType = 'rainy'; }
    else if ([71, 73, 75, 77, 85, 86].includes(c)) { title = c >= 85 ? 'Snow showers' : c === 77 ? 'Snow grains' : 'Snow'; type = 'snow'; iconType = 'snowy'; }
    else if ([95, 96, 99].includes(c)) { title = c === 95 ? 'Thunderstorm' : 'Thunderstorm with hail'; type = 'storm'; iconType = 'stormy'; }
    return { title, type, iconType };
  }
  function weatherIcon(iconType, size = 22) {
    const glyph = { sunny: '☀️', cloudy: '☁️', rainy: '🌧️', snowy: '❄️', stormy: '⛈️', foggy: '🌫️', night: '🌙' }[iconType] || '☁️';
    return `<span class="weather-glyph ${iconType}" style="font-size:${size}px" aria-hidden="true">${glyph}</span>`;
  }
  function currentHourIndex() {
    const times = state.weather?.hourly?.time || [];
    if (!times.length) return 0;
    const timezone = state.weather?.timezone || state.location?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
    let target;
    try {
      const parts = new Intl.DateTimeFormat('en', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()).reduce((result, part) => (result[part.type] = part.value, result), {});
      target = `${parts.year}-${parts.month}-${parts.day}T${parts.hour}`;
    } catch (_) { target = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}-${String(new Date().getDate()).padStart(2, '0')}T${String(new Date().getHours()).padStart(2, '0')}`; }
    const exact = times.findIndex(value => String(value).slice(0, 13) === target);
    if (exact >= 0) return exact;
    const future = times.findIndex(value => String(value) >= target + ':00');
    return future >= 0 ? future : Math.max(0, times.length - 1);
  }
  function currentValue(key, hourlyFallback = false) {
    const current = state.weather?.current || {};
    let value = current[key];
    if ((value === null || value === undefined) && hourlyFallback) {
      const idx = currentHourIndex();
      value = state.weather?.hourly?.[key]?.[idx];
    }
    return value;
  }
  function updateClock() {
    if (!state.weather || !state.location) return;
    $('#localDateTime').textContent = locationNow();
    const isDay = isLocationDaylight();
    if (state.sky.night === isDay) {
      const current = state.weather.current || {};
      const info = weatherInfo(current.weather_code, isDay);
      setScene();
      $('#heroSummary').textContent = makeSummary(info, current);
      renderHourly();
      if (state.view === 'map') drawMap();
    }
    const dailyIndex = currentDailyIndex();
    const sunrise = state.weather.daily?.sunrise?.[dailyIndex] || state.weather.daily?.sunrise?.[0];
    const sunset = state.weather.daily?.sunset?.[dailyIndex] || state.weather.daily?.sunset?.[0];
    if (sunrise && sunset) {
      const riseMinute = minuteOf(sunrise), setMinute = minuteOf(sunset);
      const progress = setMinute > riseMinute ? Math.max(0, Math.min(100, (minuteInLocationTimezone() - riseMinute) / (setMinute - riseMinute) * 100)) : 0;
      $('#sunTimes').innerHTML = `<span class="sun-time-icon">◌</span><span>Sunrise <b>${formatLocalTime(sunrise)}</b></span><span class="sun-progress"><i style="width:${progress}%"></i></span><span>Sunset <b>${formatLocalTime(sunset)}</b></span>`;
    }
  }
  function setScene() {
    const current = state.weather?.current || {};
    const isDay = isLocationDaylight();
    const info = weatherInfo(current.weather_code, isDay);
    const night = !isDay;
    const scene = info.type;
    document.body.classList.remove('scene-empty', 'scene-sunny', 'scene-cloudy', 'scene-rain', 'scene-snow', 'scene-storm', 'scene-fog', 'scene-night');
    document.body.classList.add(`scene-${scene}`);
    document.body.classList.toggle('weather-night', night);
    if (night) document.body.classList.add('scene-night');
    const theme = scene === 'storm' ? '#1a2134' : night ? '#0a1125' : scene === 'rain' ? '#263b50' : scene === 'snow' ? '#71879a' : scene === 'fog' ? '#7a8891' : '#17273b';
    $('meta[name="theme-color"]').setAttribute('content', theme);
    state.sky.type = scene;
    state.sky.night = night;
    state.sky.particles = [];
    state.sky.clouds = [];
    state.sky.last = 0;
    $('#sceneCaption').textContent = sceneCaption(info, night);
    const icon = $('#conditionIcon');
    icon.className = `condition-icon ${info.type === 'rain' ? 'is-rain' : info.type === 'snow' ? 'is-snow' : info.type === 'storm' ? 'is-storm' : info.type === 'cloudy' || info.type === 'fog' ? 'is-cloudy' : ''}`;
    icon.innerHTML = weatherIcon(info.iconType, 24);
    $('#conditionText').textContent = info.title;
    skySetup();
  }
  function sceneCaption(info, night) {
    if (info.type === 'storm') return 'Storm activity in the local atmosphere';
    if (info.type === 'rain') return 'Rain moving through your local atmosphere';
    if (info.type === 'snow') return 'Snow in your local atmosphere';
    if (info.type === 'fog') return 'Reduced visibility in the local atmosphere';
    if (night) return 'Night sky over your local atmosphere';
    if (info.type === 'cloudy') return 'Cloud layers across the local atmosphere';
    return 'A clear view of your local atmosphere';
  }
  function renderHero() {
    if (!state.weather || !state.location) return;
    const w = state.weather;
    const c = w.current || {};
    const info = weatherInfo(c.weather_code, isLocationDaylight());
    $('#cityName').textContent = state.location.name || 'Current location';
    $('#countryName').textContent = state.location.country ? `· ${state.location.country}` : '';
    $('#currentTemp').textContent = temperature(c.temperature_2m);
    $('#tempUnit').textContent = unitMark();
    $('#metricTempUnit').textContent = unitMark();
    $('#feelsLike').textContent = temperature(currentValue('apparent_temperature', true));
    $('#heroFeelsLike').textContent = `Feels like ${temperature(currentValue('apparent_temperature', true))}${unitMark()}`;
    $('#humidity').textContent = displayNumber(currentValue('relative_humidity_2m', true));
    $('#windSpeed').textContent = displayNumber(currentValue('wind_speed_10m', true));
    $('#windDirection').textContent = `From the ${cardinal(currentValue('wind_direction_10m', true))}`;
    $('#pressure').textContent = displayNumber(currentValue('pressure_msl', true));
    $('#uvIndex').textContent = displayNumber(currentValue('uv_index', true), 1);
    const vis = numberOrNull(currentValue('visibility', true));
    $('#visibility').textContent = vis === null ? '—' : displayNumber(vis / 1000, 1);
    $('#visibilityUnit').textContent = 'km';
    $('#heroSummary').textContent = makeSummary(info, c);
    const dailyIndex = currentDailyIndex();
    $('#highLow').innerHTML = `<span>H <b>${temperature(w.daily?.temperature_2m_max?.[dailyIndex] ?? w.daily?.temperature_2m_max?.[0])}${unitMark()}</b></span><span class="high-low-divider">/</span><span>L <b>${temperature(w.daily?.temperature_2m_min?.[dailyIndex] ?? w.daily?.temperature_2m_min?.[0])}${unitMark()}</b></span>`;
    const sunrise = w.daily?.sunrise?.[dailyIndex] || w.daily?.sunrise?.[0];
    const sunset = w.daily?.sunset?.[dailyIndex] || w.daily?.sunset?.[0];
    const sr = formatLocalTime(sunrise);
    const ss = formatLocalTime(sunset);
    const nowMinute = minuteInLocationTimezone();
    const riseMinute = minuteOf(sunrise), setMinute = minuteOf(sunset);
    const sunProgress = sunrise && sunset && setMinute > riseMinute ? Math.max(0, Math.min(100, (nowMinute - riseMinute) / (setMinute - riseMinute) * 100)) : 0;
    $('#sunTimes').innerHTML = `<span class="sun-time-icon">◌</span><span>Sunrise <b>${sr}</b></span><span class="sun-progress"><i style="width:${sunProgress}%"></i></span><span>Sunset <b>${ss}</b></span>`;
    $('#dataFreshness').classList.toggle('stale', state.fromCache);
    $('#dataFreshness').innerHTML = `<i></i><span>${state.fromCache ? 'SAVED CONDITIONS' : 'LIVE CONDITIONS'}</span>`;
    $('#lastUpdated').textContent = state.updatedAt ? `${state.fromCache ? 'Saved' : 'Updated'} ${new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date(state.updatedAt))}` : 'Weather updates when you need them';
    $('#modelStamp').textContent = `Open-Meteo · ${w.timezone_abbreviation || 'local model time'}`;
    $('#forecastPlace').textContent = [state.location.name, state.location.country].filter(Boolean).join(', ') || 'Current location';
    $('#liveLabel').textContent = state.fromCache ? 'LAST KNOWN ATMOSPHERE' : 'LIVE ATMOSPHERE';
    document.body.classList.toggle('offline', !navigator.onLine || state.fromCache);
    setScene();
    updateClock();
  }
  function makeSummary(info, current) {
    const feels = numberOrNull(current.apparent_temperature);
    const pop = state.weather?.hourly?.precipitation_probability?.[currentHourIndex()];
    let line = info.title;
    if (feels !== null) line += `, with a feels-like temperature of ${Math.round(feels)}${unitMark()}.`;
    if (numberOrNull(pop) !== null && Number(pop) >= 25) line += ` ${Math.round(Number(pop))}% chance of precipitation this hour.`;
    return line;
  }
  function renderHourly() {
    if (!state.weather?.hourly) return;
    const h = state.weather.hourly;
    const start = currentHourIndex();
    const items = [];
    for (let offset = 0; offset < 24; offset++) {
      const i = start + offset;
      if (!h.time?.[i]) break;
      const isNow = offset === 0;
      const info = weatherInfo(h.weather_code?.[i], isNow ? isLocationDaylight() : hourIsDay(h.time[i]));
      const pop = numberOrNull(h.precipitation_probability?.[i]);
      items.push(`<div class="hour-card" role="listitem"><span class="hour-time">${isNow ? 'Now' : safeText(formatLocalTime(h.time[i]))}</span><span class="weather-icon ${info.iconType}">${weatherIcon(info.iconType, 23)}</span><strong class="hour-temp">${temperature(h.temperature_2m?.[i])}${unitMark()}</strong><span class="hour-rain">${pop !== null ? `${RAIN_ARROW} ${Math.round(pop)}%` : ' '}</span></div>`);
    }
    $('#hourlyRail').innerHTML = items.join('');
    const details = [];
    for (let offset = 0; offset < 24; offset++) {
      const i = start + offset;
      if (!h.time?.[i]) break;
      const info = weatherInfo(h.weather_code?.[i], offset === 0 ? isLocationDaylight() : hourIsDay(h.time[i]));
      const pop = numberOrNull(h.precipitation_probability?.[i]);
      details.push(`<article class="hour-detail glass-panel"><span class="hour-time">${offset === 0 ? 'Now' : safeText(formatLocalTime(h.time[i]))}</span><span class="weather-icon ${info.iconType}">${weatherIcon(info.iconType, 22)}</span><strong>${temperature(h.temperature_2m?.[i])}${unitMark()}</strong><small>${pop !== null ? `${RAIN_ARROW} ${Math.round(pop)}%` : '—'}</small></article>`);
    }
    $('#hourlyDetailGrid').innerHTML = details.join('');
  }
  function hourIsDay(iso) {
    const sunrise = state.weather?.daily?.sunrise?.[0];
    const sunset = state.weather?.daily?.sunset?.[0];
    if (!sunrise || !sunset) return true;
    const dateKey = String(iso).slice(0, 10);
    const dayIndex = state.weather?.daily?.time?.indexOf(dateKey) ?? 0;
    const riseMinute = minuteOf(state.weather?.daily?.sunrise?.[dayIndex] || sunrise);
    const setMinute = minuteOf(state.weather?.daily?.sunset?.[dayIndex] || sunset);
    const currentMinute = minuteOf(iso);
    return currentMinute >= riseMinute && currentMinute < setMinute;
  }
  function minuteOf(iso) { const m = String(iso || '').match(/T(\d{2}):(\d{2})/); return m ? Number(m[1]) * 60 + Number(m[2]) : 0; }
  function minuteInLocationTimezone(now = new Date()) {
    const timezone = state.weather?.timezone || state.location?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
    try {
      const parts = new Intl.DateTimeFormat('en', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now).reduce((result, part) => (result[part.type] = part.value, result), {});
      return Number(parts.hour) * 60 + Number(parts.minute);
    } catch (_) { return now.getHours() * 60 + now.getMinutes(); }
  }
  function currentDailyIndex(now = new Date()) {
    const daily = state.weather?.daily;
    if (!daily?.time?.length) return 0;
    const timezone = state.weather?.timezone || state.location?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
    let today;
    try {
      const parts = new Intl.DateTimeFormat('en', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now).reduce((result, part) => (result[part.type] = part.value, result), {});
      today = `${parts.year}-${parts.month}-${parts.day}`;
    } catch (_) {
      today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    }
    const index = daily.time.indexOf(today);
    return index >= 0 ? index : 0;
  }
  function isLocationDaylight(now = new Date()) {
    const weather = state.weather;
    const daily = weather?.daily;
    if (!daily?.time?.length) return Number(weather?.current?.is_day) !== 0;
    const index = currentDailyIndex(now);
    const sunrise = daily.sunrise?.[index] || daily.sunrise?.[0];
    const sunset = daily.sunset?.[index] || daily.sunset?.[0];
    if (!sunrise || !sunset) return Number(weather?.current?.is_day) !== 0;
    const currentMinute = minuteInLocationTimezone(now);
    return currentMinute >= minuteOf(sunrise) && currentMinute < minuteOf(sunset);
  }
  function renderWeek() {
    const d = state.weather?.daily;
    if (!d?.time?.length) return;
    const highValues = d.temperature_2m_max || [];
    const lowValues = d.temperature_2m_min || [];
    const temps = [...highValues, ...lowValues].map(numberOrNull).filter(value => value !== null);
    if (!temps.length) return;
    const min = Math.min(...temps), max = Math.max(...temps), span = Math.max(1, max - min);
    const preview = [];
    const full = [];
    for (let i = 0; i < d.time.length; i++) {
      const info = weatherInfo(d.weather_code?.[i], true);
      const high = numberOrNull(highValues[i]), low = numberOrNull(lowValues[i]);
      const dayName = i === 0 ? 'Today' : formatLocalDate(d.time[i], { weekday: 'short' });
      const dayLong = i === 0 ? 'Today' : formatLocalDate(d.time[i], { weekday: 'long' });
      const precip = numberOrNull(d.precipitation_probability_max?.[i]);
      const wind = numberOrNull(d.wind_speed_10m_max?.[i]);
      const direction = cardinal(d.wind_direction_10m_dominant?.[i]);
      preview.push(`<div class="week-row" role="listitem"><span class="week-day">${safeText(dayName)}<small>${safeText(formatLocalDate(d.time[i], { month: 'short', day: 'numeric' }))}</small></span><span class="weather-icon ${info.iconType}">${weatherIcon(info.iconType, 21)}</span><span class="week-condition">${safeText(info.title)}</span><span class="week-high">${temperature(high)}${unitMark()}</span><span class="week-low">${temperature(low)}${unitMark()}</span><span class="week-pop">${precip !== null ? `${RAIN_ARROW} ${Math.round(precip)}%` : '—'}</span></div>`);
      full.push(`<article class="forecast-row" role="listitem"><div class="forecast-date">${safeText(dayLong)}<small>${safeText(formatLocalDate(d.time[i], { month: 'long', day: 'numeric' }))}</small></div><span class="weather-icon ${info.iconType}">${weatherIcon(info.iconType, 22)}</span><span class="forecast-condition">${safeText(info.title)}</span><span class="forecast-temps">${temperature(high)}${unitMark()} <span>${temperature(low)}${unitMark()}</span></span><span class="forecast-pop">${precip !== null ? `${RAIN_ARROW} ${Math.round(precip)}%` : '—'}</span><span class="forecast-wind">${wind !== null ? `${Math.round(wind)} km/h ${direction}` : '—'}</span></article>`);
    }
    $('#weekPreview').innerHTML = preview.join('');
    $('#forecastList').innerHTML = full.join('');
    renderChart(d);
  }
  function smoothPath(points) {
    if (!points.length) return '';
    let path = `M ${points[0].x} ${points[0].y}`;
    for (let i = 0; i < points.length - 1; i++) {
      const midX = (points[i].x + points[i + 1].x) / 2;
      const midY = (points[i].y + points[i + 1].y) / 2;
      path += ` Q ${points[i].x} ${points[i].y} ${midX} ${midY}`;
    }
    const last = points[points.length - 1];
    path += ` Q ${last.x} ${last.y} ${last.x} ${last.y}`;
    return path;
  }
  function renderChart(d) {
    const highs = (d.temperature_2m_max || []).map(numberOrNull);
    const lows = (d.temperature_2m_min || []).map(numberOrNull);
    const valid = [...highs, ...lows].filter(value => value !== null);
    if (!valid.length || highs.some(value => value === null) || lows.some(value => value === null)) { $('#forecastChart').innerHTML = '<div class="chart-empty">Complete temperature outlook unavailable.</div>'; return; }
    const min = Math.min(...valid), max = Math.max(...valid);
    const padding = Math.max(2, (max - min) * .2);
    const lo = min - padding, hi = max + padding;
    const xStart = 44, xEnd = 660, yTop = 25, yBottom = 195;
    const xAt = i => xStart + (xEnd - xStart) * (i / Math.max(1, highs.length - 1));
    const yAt = v => yBottom - (v - lo) / (hi - lo || 1) * (yBottom - yTop);
    const highPts = highs.map((v, i) => ({ x: xAt(i), y: yAt(v), v }));
    const lowPts = lows.map((v, i) => ({ x: xAt(i), y: yAt(v), v }));
    const highPath = smoothPath(highPts), lowPath = smoothPath(lowPts);
    const highArea = `${highPath} L ${highPts.at(-1).x} ${yBottom} L ${highPts[0].x} ${yBottom} Z`;
    const lowArea = `${lowPath} L ${lowPts.at(-1).x} ${yBottom} L ${lowPts[0].x} ${yBottom} Z`;
    const grid = [0, 1, 2].map(i => {
      const y = yTop + ((yBottom - yTop) * i / 2);
      const value = Math.round(hi - (hi - lo) * i / 2);
      return `<line class="chart-grid-line" x1="28" y1="${y}" x2="674" y2="${y}"/><text class="chart-label" x="2" y="${y + 3}">${value}${unitMark()}</text>`;
    }).join('');
    const points = highPts.map((p, i) => `<circle class="chart-point-high" cx="${p.x}" cy="${p.y}" r="3.2"><title>${safeText(formatLocalDate(d.time[i], { weekday: 'long' }))}: high ${p.v}${unitMark()}</title></circle><text class="chart-temp-label" x="${p.x}" y="${p.y - 11}" text-anchor="middle">${temperature(p.v)}${unitMark()}</text><circle class="chart-point-low" cx="${lowPts[i].x}" cy="${lowPts[i].y}" r="3"><title>Low ${lowPts[i].v}${unitMark()}</title></circle>`).join('');
    $('#forecastChart').innerHTML = `<svg viewBox="0 0 700 220" role="img" aria-label="Seven-day forecast temperature graph"><defs><linearGradient id="areaHigh" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f3bd7b" stop-opacity=".22"/><stop offset="1" stop-color="#f3bd7b" stop-opacity="0"/></linearGradient><linearGradient id="areaLow" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#89c8f5" stop-opacity=".13"/><stop offset="1" stop-color="#89c8f5" stop-opacity="0"/></linearGradient></defs>${grid}<path class="chart-area-high" d="${highArea}"/><path class="chart-area-low" d="${lowArea}"/><path class="chart-line-high" d="${highPath}"/><path class="chart-line-low" d="${lowPath}"/>${points}</svg>`;
    $('#chartDays').innerHTML = d.time.map((date, i) => `<span>${safeText(i === 0 ? 'Today' : formatLocalDate(date, { weekday: 'short' }))}</span>`).join('');
  }
  function renderAir() {
    const a = state.air?.current;
    if (!a) {
      $('#airValue').textContent = '—';
      $('#airStatus').textContent = state.ancillaryLoading ? 'Checking current air data' : 'Air quality unavailable';
      $('#airMetric').textContent = state.fromCache ? 'No saved air response' : 'Open-Meteo Air Quality';
      $('#airUpdated').textContent = '—';
      return;
    }
    const usValue = numberOrNull(a.us_aqi);
    const europeanValue = numberOrNull(a.european_aqi);
    const useUS = (state.location?.country_code === 'US' && usValue !== null) || europeanValue === null && usValue !== null;
    const value = useUS ? usValue : europeanValue;
    const metric = useUS ? 'US AQI' : 'European AQI';
    $('#airPollutant').textContent = metric;
    $('#airMetric').textContent = `Open-Meteo · ${metric}`;
    $('#airUpdated').textContent = a.time ? formatLocalTime(a.time) : 'Current model';
    if (value === null) {
      $('#airValue').textContent = '—';
      $('#airStatus').textContent = 'Index not available here';
      return;
    }
    const bands = useUS ? [50, 100, 150, 200, 300] : [20, 40, 60, 80, 100];
    const labels = useUS ? ['Good', 'Moderate', 'Unhealthy for sensitive groups', 'Unhealthy', 'Very unhealthy', 'Hazardous'] : ['Good', 'Fair', 'Moderate', 'Poor', 'Very poor', 'Extremely poor'];
    const level = bands.findIndex(limit => value <= limit);
    const selectedLevel = level < 0 ? 5 : level;
    $('#airValue').textContent = Math.round(value);
    $('#airStatus').textContent = labels[selectedLevel];
    $('.air-scale').dataset.level = String(selectedLevel);
    const colors = ['#a4e6be', '#c3e29e', '#f0d58f', '#efb18d', '#dc91a0', '#bd95d4'];
    $('#airValue').style.color = colors[selectedLevel];
    $('#airPulse').style.background = colors[selectedLevel];
    $('#airPulse').style.boxShadow = `0 0 10px ${colors[selectedLevel]}88`;
  }
  function renderAlerts() {
    const box = $('#alertContent');
    if (state.location?.country_code !== 'US') {
      box.innerHTML = '<p>The official alert feed available here is currently limited to the United States.</p>';
      return;
    }
    if (state.alerts?.status === 'loading') { box.innerHTML = '<p>Checking the official alert feed for this location…</p>'; return; }
    if (!state.alerts || state.alerts.status === 'unavailable') {
      box.innerHTML = '<p>Official alert information could not be reached. Check your local weather service for urgent updates.</p>';
      return;
    }
    const features = state.alerts.features || [];
    if (!features.length) { box.innerHTML = '<p>No active alerts reported for this location by the National Weather Service.</p>'; return; }
    box.innerHTML = features.slice(0, 3).map(feature => {
      const p = feature.properties || {};
      const ends = p.ends || p.expires;
      return `<div class="alert-item"><strong>${safeText(p.event || 'Weather alert')}</strong><span>${safeText(p.headline || p.description || 'Details are available from the National Weather Service.')}</span>${ends ? `<span>Until ${safeText(new Date(ends).toLocaleString())}</span>` : ''}<a href="${safeHttpsUrl(p['@id'])}" target="_blank" rel="noreferrer">Official alert details ${UP_RIGHT_ARROW}</a></div>`;
    }).join('');
  }
  function renderAll() {
    const hasData = Boolean(state.weather && state.location);
    $('#weatherContent').hidden = !hasData;
    $('#emptyState').hidden = hasData;
    if (!hasData) return;
    renderHero();
    renderHourly();
    renderWeek();
    renderAir();
    renderAlerts();
    $('#radarLocation').innerHTML = `<span class="radar-location-dot"></span><span>${safeText([state.location.name, state.location.country].filter(Boolean).join(', ') || 'Selected location')}</span>`;
    renderExtendedViews();
    window.dispatchEvent(new CustomEvent('ar-weather:update', { detail: { location: state.location, weather: state.weather } }));
    if (state.view === 'map') setTimeout(drawMap, 0);
  }

  function renderExtendedViews() {
    if (!state.weather || !state.location) return;
    const place = [state.location.name, state.location.country].filter(Boolean).join(', ') || 'Selected location';
    ['hourlyPlace', 'detailsPlace'].forEach(id => { const el = $('#' + id); if (el) el.textContent = place; });
    const fullRail = $('#hourlyFullRail');
    const detailRail = $('#hourlyDetailGrid');
    if (fullRail && detailRail) fullRail.innerHTML = detailRail.innerHTML;
    const set = (id, value, suffix = '') => { const el = $('#' + id); if (el) el.textContent = value === null || value === undefined || value === '' ? '—' : `${value}${suffix}`; };
    set('detailDewPoint', displayNumber(currentValue('dew_point_2m', true), 1), unitMark());
    set('detailCloudCover', displayNumber(currentValue('cloud_cover', true)), '%');
    set('detailPrecip', displayNumber(currentValue('precipitation', true), 1), ' mm');
    set('detailGusts', displayNumber(currentValue('wind_gusts_10m', true)), ' km/h');
    const sunrise = state.weather.daily?.sunrise?.[0], sunset = state.weather.daily?.sunset?.[0];
    set('detailSunrise', formatLocalTime(sunrise)); set('detailSunset', formatLocalTime(sunset));
    const sunCopy = $('#detailSunCopy'); if (sunCopy) sunCopy.textContent = `${formatLocalTime(sunrise)} sunrise · ${formatLocalTime(sunset)} sunset · ${state.weather.timezone_abbreviation || 'local time'}`;
    renderSavedLocations();
    syncSettingsUI();
    syncCalibrationUI();
  }

  function renderSavedLocations() {
    const box = $('#savedLocationsList');
    if (!box) return;
    const locations = window.ARWeatherModules?.locationApi?.readSavedLocations?.() || [];
    if (!locations.length) { box.innerHTML = '<div class="saved-empty"><span class="empty-orb"></span><div><strong>No saved locations yet</strong><p>Search for a city, then save it here for quick switching.</p></div></div>'; return; }
    box.innerHTML = locations.map((item, index) => `<article class="saved-location-row"><button class="saved-select" type="button" data-saved-index="${index}"><span class="saved-location-icon">⌖</span><span><strong>${safeText(item.name)}</strong><small>${safeText([item.admin1, item.country].filter(Boolean).join(', ') || item.timezone || 'Selected place')}</small></span></button><button class="saved-remove" type="button" data-saved-index="${index}" aria-label="Remove ${safeText(item.name)}">×</button></article>`).join('');
    box._locations = locations;
  }

  function persistSettings() {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (_) {}
    window.dispatchEvent(new CustomEvent('ar-weather:preferences', { detail: { wallpaperSync: settings.wallpaperSync, animations: settings.animations, batterySaving: settings.batterySaving, reduceMotion: settings.reduceMotion, clock24Hour: settings.clock24Hour, lightAppearance: settings.lightAppearance } }));
  }
  function syncSettingsUI() {
    const ids = { automaticLocation: 'settingAutoLocation', wallpaperSync: 'settingWallpaperSync', animations: 'settingAnimations', batterySaving: 'settingBattery', reduceMotion: 'settingReduceMotion' };
    Object.entries(ids).forEach(([key, id]) => { const el = $('#' + id); if (el) el.checked = Boolean(settings[key]); });
    const homeAuto = $('#homeAutoLocation'), homeAutoState = $('#homeAutoLocationState');
    if (homeAuto) homeAuto.setAttribute('aria-pressed', String(Boolean(settings.automaticLocation)));
    if (homeAutoState) homeAutoState.textContent = settings.automaticLocation ? 'On' : 'Off';
    ['Celsius', 'Fahrenheit'].forEach(unit => { const el = $('#setting' + unit); if (el) el.classList.toggle('active', (unit === 'Celsius') === (state.unit === 'celsius')); });
    ['12Hour', '24Hour'].forEach(format => { const el = $('#setting' + format); if (el) el.classList.toggle('active', (format === '24Hour') === settings.clock24Hour); });
    const dark = $('#settingDark'), light = $('#settingLight'); if (dark) dark.classList.toggle('active', !settings.lightAppearance); if (light) light.classList.toggle('active', settings.lightAppearance);
  }
  function syncCalibrationUI() {
    const engine = window.ARWeatherModules?.wallpaper;
    if (!engine) return;
    const markers = engine.getTimelineMarkers?.() || {};
    const fields = { calibrationSunrise: 'sunrise', calibrationAfternoon: 'afternoon', calibrationSunset: 'sunset', calibrationNight: 'night' };
    Object.entries(fields).forEach(([id, key]) => { const input = $('#' + id), output = $('#' + id + 'Value'); if (input) input.value = Math.round(Number(markers[key] || 0) * 100); if (output) output.textContent = Math.round(Number(markers[key] || 0) * 100) + '%'; });
    const status = $('#calibrationStatus'); if (status) status.textContent = engine.isCalibrated?.() ? 'Calibration saved on this device' : 'Calibration not verified';
  }
  function setSetting(key, value) {
    settings[key] = value; persistSettings(); syncSettingsUI();
    if (key === 'lightAppearance') document.body.classList.toggle('light-mode', Boolean(value));
    if (key === 'batterySaving') { state.sky.quality = value ? .48 : (isLowMemory ? .62 : 1); const engine = window.ARWeatherModules?.wallpaper; if (engine) { engine.interval = value ? 60000 : 30000; engine.stop?.(); engine.start?.(); } if (state.weather) skySetup(); }
    if (key === 'clock24Hour') updateClock();
    if (key === 'automaticLocation' && value) locate();
  }
  function saveCurrentLocation() {
    if (!state.location) { toast('Choose a city before saving it.'); openSearch(); return; }
    const saved = window.ARWeatherModules?.locationApi?.saveLocation?.(state.location) || [];
    renderSavedLocations(); toast(`${state.location.name} saved to your places.`);
    return saved;
  }

  async function fetchJSON(url, options = {}) {
    let lastError;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const controller = new AbortController();
      const relayAbort = () => controller.abort();
      if (options.signal) {
        if (options.signal.aborted) controller.abort();
        else options.signal.addEventListener('abort', relayAbort, { once: true });
      }
      const timer = setTimeout(() => controller.abort(), options.timeout || 14000);
      try {
        const response = await fetch(url, { mode: 'cors', cache: options.cache || 'no-cache', signal: controller.signal, headers: options.headers || {} });
        if (!response.ok) throw new Error(`Request failed (${response.status})`);
        return await response.json();
      } catch (error) {
        lastError = error;
        if (error.name === 'AbortError' || attempt === 2) throw error;
        await new Promise(resolve => setTimeout(resolve, 250 * (attempt + 1)));
      } finally {
        clearTimeout(timer);
        if (options.signal) options.signal.removeEventListener('abort', relayAbort);
      }
    }
    throw lastError || new Error('Request failed');
  }
  function weatherURL(location) {
    const url = new URL('https://api.open-meteo.com/v1/forecast');
    url.search = new URLSearchParams({ latitude: String(location.latitude), longitude: String(location.longitude), current: CURRENT_FIELDS, hourly: HOURLY_FIELDS, daily: DAILY_FIELDS, forecast_days: '7', forecast_hours: '168', timezone: 'auto', wind_speed_unit: 'kmh', temperature_unit: state.unit }).toString();
    return url.toString();
  }
  function airURL(location) {
    const url = new URL('https://air-quality-api.open-meteo.com/v1/air-quality');
    url.search = new URLSearchParams({ latitude: String(location.latitude), longitude: String(location.longitude), current: 'european_aqi,us_aqi,pm2_5,pm10,ozone,nitrogen_dioxide', timezone: 'auto', forecast_days: '1' }).toString();
    return url.toString();
  }
  async function reverseLocation(latitude, longitude) {
    const params = new URLSearchParams({ format: 'jsonv2', lat: String(latitude), lon: String(longitude), zoom: '10', addressdetails: '1' });
    try {
      const data = await fetchJSON(`https://nominatim.openstreetmap.org/reverse?${params}`, { timeout: 9000, cache: 'force-cache', headers: { 'Accept-Language': 'en' } });
      const a = data.address || {};
      const name = a.city || a.town || a.village || a.municipality || a.county || a.suburb || data.name || 'Current location';
      return { name, country: a.country || '', country_code: (a.country_code || '').toUpperCase(), latitude: Number(latitude), longitude: Number(longitude), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone };
    } catch (_) {
      return { name: 'Current location', country: '', country_code: '', latitude: Number(latitude), longitude: Number(longitude) };
    }
  }
  async function requestAlerts(location, signal) {
    if (location.country_code !== 'US') return { status: 'unsupported', features: [] };
    const url = `https://api.weather.gov/alerts/active?point=${encodeURIComponent(location.latitude)},${encodeURIComponent(location.longitude)}`;
    try { return await fetchJSON(url, { signal, timeout: 10000, cache: 'no-cache', headers: { Accept: 'application/geo+json' } }); }
    catch (_) { return { status: 'unavailable', features: [] }; }
  }
  function cacheMatches(location, unit = state.unit) {
    const cache = getCache();
    if (!cache?.weather || !cache?.location || cache.unit !== unit) return null;
    const samePlace = location.name && cache.location.name === location.name && (location.country_code || '') === (cache.location.country_code || '');
    const distance = Math.abs(Number(cache.location.latitude) - Number(location.latitude)) + Math.abs(Number(cache.location.longitude) - Number(location.longitude));
    return samePlace || distance < 0.02 ? cache : null;
  }
  async function loadWeather(location, { silent = false, doReverse = false } = {}) {
    const seq = (state.loadSeq || 0) + 1;
    state.loadSeq = seq;
    if (state.requestController) state.requestController.abort();
    const controller = new AbortController();
    state.requestController = controller;
    state.loading = true;
    document.body.classList.add('data-loading');
    $('#refreshBtn').classList.add('spinning');
    const previous = { location: state.location, weather: state.weather, air: state.air, alerts: state.alerts, updatedAt: state.updatedAt, fromCache: state.fromCache };
    state.ancillaryLoading = false;
    state.location = location;
    const cached = cacheMatches(location);
    if (cached && (!state.weather || !silent)) {
      state.weather = cached.weather;
      state.air = cached.air;
      state.alerts = cached.alerts;
      state.updatedAt = cached.updatedAt;
      state.fromCache = true;
      renderAll();
    }
    try {
      let resolvedLocation = location;
      if (doReverse && (!location.name || location.name === 'Current location')) {
        resolvedLocation = await reverseLocation(location.latitude, location.longitude);
      }
      const weatherPromise = fetchJSON(weatherURL(resolvedLocation), { signal: controller.signal });
      const airPromise = fetchJSON(airURL(resolvedLocation), { signal: controller.signal }).catch(() => null);
      const alertsPromise = requestAlerts(resolvedLocation, controller.signal);
      const weather = await weatherPromise;
      if (seq !== state.loadSeq) return;
      state.location = resolvedLocation;
      state.mapCenter = { lat: Number(resolvedLocation.latitude), lon: Number(resolvedLocation.longitude) };
      state.weather = weather;
      state.air = null;
      state.alerts = { status: 'loading', features: [] };
      state.ancillaryLoading = true;
      state.updatedAt = new Date().toISOString();
      state.fromCache = false;
      state.loading = false;
      renderAll();
      saveCache();
      if (state.view === 'map' && Date.now() - state.radarFetchTime > 300000) loadRadar(true);
      Promise.all([airPromise, alertsPromise]).then(([air, alerts]) => {
        if (seq !== state.loadSeq) return;
        state.air = air;
        state.alerts = alerts;
        state.ancillaryLoading = false;
        renderAir(); renderAlerts();
        saveCache();
      });
      return true;
    } catch (error) {
      if (seq !== state.loadSeq || error.name === 'AbortError') return;
      state.loading = false;
      const fallback = cached || (previous.weather && previous.location ? previous : null);
      if (fallback?.weather) {
        state.location = fallback.location;
        state.weather = fallback.weather;
        state.air = fallback.air;
        state.alerts = fallback.alerts?.status === 'loading' ? null : fallback.alerts;
        state.updatedAt = fallback.updatedAt;
        state.fromCache = true;
        state.ancillaryLoading = false;
        renderAll();
        if (!silent) toast('Showing the last saved weather. Connect to update live conditions.');
      } else {
        state.location = location;
        if (!silent) toast(`Could not load live weather: ${error.message || 'Check your connection.'}`, 'error');
        if (!state.weather) {
          $('#liveLabel').textContent = 'CONNECTION NEEDED';
          $('#dataFreshness').innerHTML = '<i></i><span>WEATHER UNAVAILABLE</span>';
          $('#emptyState p').textContent = 'Live weather could not be reached. Check your connection, then refresh or search again.';
        }
      }
      return false;
    } finally {
      if (seq === state.loadSeq) {
        state.loading = false;
        document.body.classList.remove('data-loading');
        $('#refreshBtn').classList.remove('spinning');
      }
    }
  }
  async function locate({ silent = false } = {}) {
    const intent = ++state.locationIntent;
    const host = window.location.hostname;
    const trustedLocalHost = ['localhost', '127.0.0.1', '::1'].includes(host);
    if (!window.isSecureContext && !trustedLocalHost) {
      toast('GPS needs HTTPS. On this phone use http://localhost:8000; a network IP over HTTP cannot request location.', 'error', 7000);
      return;
    }
    if (!navigator.geolocation) { toast('Location is not available in this browser. Search for a city instead.', 'error', 6000); return; }
    try {
      const permission = await navigator.permissions?.query?.({ name: 'geolocation' });
      if (permission?.state === 'denied') {
        toast('Location is blocked. Open this site’s browser settings and set Location to Allow, then reload.', 'error', 7000);
        return;
      }
    } catch (_) { /* Some Android WebViews do not implement the Permissions API. */ }
    if (intent !== state.locationIntent) return;
    $('#locateBtn').classList.add('spinning');
    if (!silent) toast('Finding your location…');
    navigator.geolocation.getCurrentPosition(async position => {
      if (intent !== state.locationIntent) return;
      const location = await reverseLocation(position.coords.latitude, position.coords.longitude);
      if (intent !== state.locationIntent) return;
      $('#locateBtn').classList.remove('spinning');
      const loaded = await loadWeather(location, { silent: true });
      if (!silent) toast(loaded ? `Weather located for ${location.name}.` : 'Your location was found, but live weather could not be reached.', loaded ? '' : 'error');
    }, error => {
      if (intent !== state.locationIntent) return;
      $('#locateBtn').classList.remove('spinning');
      const message = error.code === 1 ? 'Location was denied. Allow it in browser site settings, or Android Settings → Apps → AR WEATHER → Permissions → Location.' : error.code === 2 ? 'Your location could not be determined. Check device location is enabled, or search for a city.' : 'Location took too long. Check device location is enabled, or try searching for a city.';
      if (!silent) toast(message, 'error', 7000);
      else if (!state.weather) toast(message, 'error', 7000);
    }, { enableHighAccuracy: false, timeout: 12000, maximumAge: 300000 });
  }
  async function searchLocations(query) {
    const q = query.trim();
    const version = ++state.searchVersion;
    if (q.length < 2) { $('#searchResults').hidden = q.length === 0; $('#searchResults').innerHTML = q ? '<div class="search-prompt">Enter at least two characters to search.</div>' : ''; return; }
    $('#searchResults').hidden = false;
    $('#searchResults').innerHTML = '<div class="search-loading">Looking across the map…</div>';
    const params = new URLSearchParams({ name: q, count: '8', language: 'en', format: 'json' });
    try {
      const data = await fetchJSON(`https://geocoding-api.open-meteo.com/v1/search?${params}`, { timeout: 10000 });
      if (version !== state.searchVersion) return;
      const results = data.results || [];
      if (!results.length) { $('#searchResults').innerHTML = '<div class="search-empty">No matching places found. Try a nearby city or a longer name.</div>'; return; }
      $('#searchResults').innerHTML = results.map((item, index) => {
        const details = [item.admin1, item.country].filter((part, i, arr) => part && arr.indexOf(part) === i).join(', ');
        return `<button class="search-result" role="option" aria-selected="false" type="button" data-result="${index}"><span class="result-pin"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s7-6.1 7-12a7 7 0 1 0-14 0c0 5.9 7 12 7 12Z"/><circle cx="12" cy="9" r="2.4"/></svg></span><span class="result-info"><strong>${safeText(item.name)}</strong><small>${safeText(details || item.country_code || 'Location')}</small></span><span class="result-coords">${Number(item.latitude).toFixed(2)}°, ${Number(item.longitude).toFixed(2)}°</span></button>`;
      }).join('');
      $$('.search-result').forEach((button, index) => button.addEventListener('click', () => {
        const item = results[index];
        state.locationIntent++;
        $('#locateBtn').classList.remove('spinning');
        const loc = { name: item.name, country: item.country, country_code: (item.country_code || '').toUpperCase(), admin1: item.admin1 || '', latitude: item.latitude, longitude: item.longitude, timezone: item.timezone };
        $('#citySearch').value = '';
        $('#searchResults').hidden = true;
        $('#searchResults').innerHTML = '';
        loadWeather(loc).then(() => {
          const selected = state.location && state.location.name === loc.name && state.location.country_code === loc.country_code;
          if (state.weather && selected) { history.replaceState(null, '', '#today'); switchView('today'); }
        });
      }));
    } catch (_) {
      if (version === state.searchVersion) $('#searchResults').innerHTML = '<div class="search-empty">Could not reach location search. Check your connection and try again.</div>';
    }
  }
  function openSearch() {
    const input = $('#citySearch');
    input.focus();
  }
  function switchView(name) {
    const view = ['today', 'hourly', 'forecast', 'details', 'map', 'saved', 'settings'].includes(name) ? name : 'today';
    state.view = view;
    document.body.dataset.view = view;
    const backButton = $('#sectionBack');
    if (backButton) backButton.hidden = view === 'today';
    $$('.view').forEach(section => {
      const active = section.id === `${view}View`;
      section.hidden = !active;
      section.classList.toggle('active', active);
    });
    $$('[data-nav]').forEach(button => button.classList.toggle('active', button.dataset.nav === view));
    if (view !== 'map' && state.radarPlaying) stopRadarPlayback();
    if (view === 'forecast' && state.weather) renderWeek();
    if (view === 'hourly' && state.weather) renderHourly();
    if (view === 'details' && state.weather) renderExtendedViews();
    if (view === 'saved') renderSavedLocations();
    if (view === 'settings') syncSettingsUI();
    if (view === 'map') {
      if (state.location) state.mapCenter = { lat: Number(state.location.latitude), lon: Number(state.location.longitude) };
      resizeMap();
      if (Date.now() - state.radarFetchTime > 300000 || !state.radarFrames.length) loadRadar();
      else drawMap();
    }
    window.scrollTo({ top: 0, behavior: prefersReducedMotion ? 'auto' : 'smooth' });
  }
  function openAbout() { $('#aboutDialog').showModal(); }
  function openLiveWallpaper() {
    const bridge = window.ArWeatherWallpaper;
    if (!bridge) { toast('Live wallpaper is available in the installed Android app.'); return; }
    if (!state.location || numberOrNull(state.location.latitude) === null || numberOrNull(state.location.longitude) === null) {
      toast('Share your location or search a city first; the wallpaper uses it for sunrise and sunset.');
      locate();
      return;
    }
    syncWallpaperLocation();
    try { bridge.openLiveWallpaper(); }
    catch (_) { toast('Could not open the Android wallpaper preview. Try again.', 'error'); }
  }
  function toggleUnits() {
    const oldUnit = state.unit;
    state.unit = state.unit === 'celsius' ? 'fahrenheit' : 'celsius';
    if (state.weather) state.weather = convertWeatherUnits(state.weather, oldUnit, state.unit);
    document.body.classList.toggle('unit-celsius', state.unit === 'celsius');
    document.body.classList.toggle('unit-fahrenheit', state.unit === 'fahrenheit');
    try { localStorage.setItem(PREF_KEY, JSON.stringify({ unit: state.unit })); } catch (_) {}
    if (state.weather && state.location) renderAll();
    if (!state.location) return;
    toast(`Switching to ${state.unit === 'celsius' ? 'Celsius' : 'Fahrenheit'}…`);
    loadWeather(state.location, { silent: true });
  }

  function convertWeatherUnits(weather, from, to) {
    if (from === to || !weather) return weather;
    const convert = value => value == null ? value : from === 'celsius' ? Number(value) * 9 / 5 + 32 : (Number(value) - 32) * 5 / 9;
    const next = JSON.parse(JSON.stringify(weather));
    for (const group of ['current', 'hourly', 'daily']) {
      if (!next[group]) continue;
      for (const [key, value] of Object.entries(next[group])) {
        if (!/(^temperature_2m|^apparent_temperature)/.test(key)) continue;
        next[group][key] = Array.isArray(value) ? value.map(convert) : convert(value);
      }
    }
    if (next.current_units) { next.current_units.temperature_2m = to === 'celsius' ? '°C' : '°F'; next.current_units.apparent_temperature = to === 'celsius' ? '°C' : '°F'; }
    if (next.hourly_units) { next.hourly_units.temperature_2m = to === 'celsius' ? '°C' : '°F'; next.hourly_units.apparent_temperature = to === 'celsius' ? '°C' : '°F'; }
    if (next.daily_units) { next.daily_units.temperature_2m_max = to === 'celsius' ? '°C' : '°F'; next.daily_units.temperature_2m_min = to === 'celsius' ? '°C' : '°F'; }
    return next;
  }
  function restoreCache() {
    const cache = getCache();
    if (!cache?.weather || !cache?.location) return false;
    state.location = cache.location;
    state.weather = cache.unit === state.unit ? cache.weather : convertWeatherUnits(cache.weather, cache.unit || 'celsius', state.unit);
    state.air = cache.air;
    state.alerts = cache.alerts;
    state.updatedAt = cache.updatedAt;
    state.fromCache = true;
    renderAll();
    return true;
  }
  function initialize() {
    if (navigator.connection?.saveData) state.sky.quality = Math.min(state.sky.quality, .5);
    setupEvents();
    startClock();
    const hadSaved = restoreCache();
    if (hadSaved && state.location) loadWeather(state.location, { silent: true });
    if (settings.automaticLocation) locate({ silent: true });
    state.refreshTimer = window.setInterval(() => {
      if (!document.hidden && state.location && navigator.onLine) loadWeather(state.location, { silent: true });
    }, 15 * 60 * 1000);
    if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
      let refreshingForWorker = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (refreshingForWorker) return;
        refreshingForWorker = true;
        location.reload();
      });
      navigator.serviceWorker.register('./service-worker.js').then(registration => registration.update()).catch(() => {});
    }
    dismissLaunchScreen();
  }
  function startClock() { state.clockTimer = setInterval(updateClock, 30000); }
  function setupEvents() {
    $$('[data-nav]').forEach(el => el.addEventListener('click', event => {
      event.preventDefault();
      const view = el.dataset.nav;
      history.replaceState(null, '', `#${view}`);
      switchView(view);
    }));
    $('#emptySearch').addEventListener('click', openSearch);
    $('#sectionBack').addEventListener('click', () => { history.replaceState(null, '', '#today'); switchView('today'); });
    $('#locateBtn').addEventListener('click', () => locate());
    $('#homeAutoLocation')?.addEventListener('click', () => { const setting = $('#settingAutoLocation'); if (setting) { setting.checked = !settings.automaticLocation; setting.dispatchEvent(new Event('change', { bubbles: true })); } });
    $('#emptyLocate').addEventListener('click', () => locate());
    $('#unitBtn').addEventListener('click', toggleUnits);
    $('#aboutBtn').addEventListener('click', openAbout);
    const wallpaperPanel = $('#wallpaperPanel');
    if (wallpaperPanel && window.ArWeatherWallpaper) wallpaperPanel.hidden = false;
    $('#wallpaperBtn').addEventListener('click', openLiveWallpaper);
    $('#refreshBtn').addEventListener('click', () => state.location ? loadWeather(state.location) : locate());
    $('#saveCurrentLocation')?.addEventListener('click', saveCurrentLocation);
    $('#settingsRefresh')?.addEventListener('click', () => state.location ? loadWeather(state.location) : locate());
    $('#requestLocationPermission')?.addEventListener('click', () => locate());
    [['settingAutoLocation', 'automaticLocation'], ['settingWallpaperSync', 'wallpaperSync'], ['settingAnimations', 'animations'], ['settingBattery', 'batterySaving'], ['settingReduceMotion', 'reduceMotion']].forEach(([id, key]) => {
      $('#' + id)?.addEventListener('change', event => setSetting(key, event.currentTarget.checked));
    });
    $('#settingCelsius')?.addEventListener('click', () => { if (state.unit !== 'celsius') toggleUnits(); });
    $('#settingFahrenheit')?.addEventListener('click', () => { if (state.unit !== 'fahrenheit') toggleUnits(); });
    $('#setting12Hour')?.addEventListener('click', () => setSetting('clock24Hour', false));
    $('#setting24Hour')?.addEventListener('click', () => setSetting('clock24Hour', true));
    $('#settingDark')?.addEventListener('click', () => setSetting('lightAppearance', false));
    $('#settingLight')?.addEventListener('click', () => setSetting('lightAppearance', true));
    ['calibrationSunrise', 'calibrationAfternoon', 'calibrationSunset', 'calibrationNight'].forEach(id => {
      $('#' + id)?.addEventListener('input', event => { const output = $('#' + id + 'Value'); if (output) output.textContent = event.currentTarget.value + '%'; });
    });
    $('#calibrationSave')?.addEventListener('click', () => {
      const engine = window.ARWeatherModules?.wallpaper;
      if (!engine) return;
      const value = id => Number($('#' + id)?.value || 0) / 100;
      try { engine.setTimelineMarkers({ sunrise: value('calibrationSunrise'), afternoon: value('calibrationAfternoon'), sunset: value('calibrationSunset'), night: value('calibrationNight') }); syncCalibrationUI(); toast('Wallpaper timeline saved.'); } catch (error) { toast(error.message || 'Could not save calibration.', 'error'); }
    });
    $('#calibrationReset')?.addEventListener('click', () => { window.ARWeatherModules?.wallpaper?.resetTimelineCalibration?.(); syncCalibrationUI(); toast('Wallpaper timeline reset to configurable defaults.'); });
    $('#citySearch').addEventListener('input', event => {
      clearTimeout(state.searchTimer);
      const q = event.target.value;
      state.searchTimer = setTimeout(() => searchLocations(q), 260);
    });
    $('#citySearch').addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); clearTimeout(state.searchTimer); searchLocations(event.currentTarget.value); } if (event.key === 'Escape') { $('#searchResults').hidden = true; event.currentTarget.blur(); } });
    document.addEventListener('click', event => {
      const close = event.target.closest('[data-close]');
      const savedSelect = event.target.closest('.saved-select');
      const savedRemove = event.target.closest('.saved-remove');
      const savedBox = $('#savedLocationsList');
      const savedIndex = Number((savedSelect || savedRemove)?.dataset.savedIndex);
      const savedLocations = savedBox?._locations || [];
      if (Number.isInteger(savedIndex) && savedLocations[savedIndex]) {
        if (savedRemove) {
          const removed = savedLocations[savedIndex];
          window.ARWeatherModules?.locationApi?.removeSavedLocation?.(removed);
          renderSavedLocations();
          toast(removed.name + ' removed from saved locations.');
        } else {
          loadWeather(savedLocations[savedIndex]).then(() => switchView('today'));
        }
      }
      if (close) $('#' + close.dataset.close)?.close();
      if (!event.target.closest('.header-center')) $('#searchResults').hidden = true;
    });
    document.addEventListener('keydown', event => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); openSearch(); }
      if (event.key === 'Escape' && state.radarPlaying) stopRadarPlayback();
    });
    $('#radarRange').addEventListener('input', event => {
      state.radarIndex = Number(event.currentTarget.value);
      updateRadarTimeline();
      drawMap();
    });
    $('#radarPlay').addEventListener('click', () => state.radarPlaying ? stopRadarPlayback() : startRadarPlayback());
    $('#radarRefresh').addEventListener('click', () => loadRadar(true));
    $('#zoomIn').addEventListener('click', () => zoomMap(1));
    $('#zoomOut').addEventListener('click', () => zoomMap(-1));
    $('#recenterMap').addEventListener('click', () => {
      if (state.location) state.mapCenter = { lat: Number(state.location.latitude), lon: Number(state.location.longitude) };
      state.radarZoom = 6;
      drawMap();
    });
    setupMapEvents();
    let touchY = null, pullDistance = 0, pullActive = false, pullRefreshing = false;
    const pullIndicator = $('#pullRefreshIndicator');
    const pullLabel = $('#pullRefreshLabel');
    const finishPull = () => {
      pullRefreshing = false; pullActive = false; pullDistance = 0; touchY = null;
      document.body.classList.remove('pull-refreshing');
      pullIndicator.classList.remove('visible');
      pullIndicator.style.removeProperty('--pull-offset');
      pullIndicator.classList.remove('ready');
      pullLabel.textContent = 'Pull to refresh';
    };
    document.addEventListener('touchstart', event => {
      const target = event.target instanceof Element ? event.target : null;
      const blocked = target?.closest('input,textarea,select,button,a,dialog,.header-search-results,.radar-map-wrap,[role="slider"]');
      if (window.scrollY <= 1 && event.touches.length === 1 && !blocked && !pullRefreshing) {
        touchY = event.touches[0].clientY; pullDistance = 0; pullActive = false;
      } else touchY = null;
    }, { passive: true });
    document.addEventListener('touchmove', event => {
      if (touchY === null || pullRefreshing || event.touches.length !== 1 || window.scrollY > 1) return;
      const delta = event.touches[0].clientY - touchY;
      if (delta <= 0) { if (pullActive) finishPull(); return; }
      if (delta < 5 && !pullActive) return;
      event.preventDefault();
      pullActive = true;
      pullDistance = Math.min(112, delta * .48);
      pullIndicator.style.setProperty('--pull-offset', `${Math.max(8, pullDistance - 34)}px`);
      pullIndicator.classList.add('visible');
      const ready = pullDistance >= 70;
      pullIndicator.classList.toggle('ready', ready);
      pullLabel.textContent = ready ? 'Release to refresh' : 'Pull to refresh';
    }, { passive: false });
    document.addEventListener('touchend', async event => {
      if (!pullActive) { touchY = null; return; }
      const shouldRefresh = pullDistance >= 70;
      touchY = null; pullActive = false;
      if (!shouldRefresh) { finishPull(); return; }
      pullRefreshing = true;
      document.body.classList.add('pull-refreshing');
      pullIndicator.style.setProperty('--pull-offset', '12px');
      pullLabel.textContent = 'Refreshing weather…';
      try {
        if (state.location) await loadWeather(state.location);
        else locate();
      } finally {
        window.setTimeout(finishPull, state.location ? 380 : 1200);
      }
    }, { passive: true });
    document.addEventListener('touchcancel', finishPull, { passive: true });
    window.addEventListener('resize', () => {
      if (state.weather) skySetup();
      if (state.view === 'map') resizeMap();
    }, { passive: true });
    window.addEventListener('online', () => { document.body.classList.remove('offline'); if (state.location) loadWeather(state.location, { silent: true }); });
    window.addEventListener('offline', () => document.body.classList.add('offline'));
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { cancelAnimationFrame(state.sky.raf); state.sky.raf = 0; state.sky.last = 0; state.sky.lastRafTime = 0; state.sky.frameAccumulator = 0; }
      else {
        skyAnimate();
        if (state.view === 'map') drawMap();
        if (state.location && Date.now() - Date.parse(state.updatedAt || 0) > 15 * 60 * 1000 && navigator.onLine) loadWeather(state.location, { silent: true });
      }
    });
    if (location.hash && ['#today', '#hourly', '#forecast', '#details', '#map', '#saved', '#settings'].includes(location.hash)) switchView(location.hash.slice(1));
  }

  // Procedural sky: restrained canvas layers keep the scene atmospheric on mobile GPUs.
  function skyDpr() {
    const cap = isLowMemory ? 0.88 : isMobileGPU ? 1.0 : 1.35;
    return Math.min(window.devicePixelRatio || 1, cap);
  }
  function skySetup() {
    const canvas = $('#skyCanvas');
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(1, rect.width), height = Math.max(1, rect.height);
    const dpr = skyDpr();
    const pixelWidth = Math.floor(width * dpr), pixelHeight = Math.floor(height * dpr);
    if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
    if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
    const ctx = canvas.getContext('2d', { alpha: true, desynchronized: true });
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    state.sky.context = ctx;
    state.sky.width = width;
    state.sky.height = height;
    state.sky.dpr = dpr;

    const type = state.sky.type;
    const base = type === 'storm' ? 28 : type === 'rain' ? 42 : type === 'snow' ? 50 : type === 'cloudy' ? 45 : type === 'fog' ? 20 : 18;
    const cover = numberOrNull(state.weather?.current?.cloud_cover) ?? 35;
    const coverageScale = type === 'sunny' ? .18 + cover / 100 * 1.4 : type === 'cloudy' || type === 'fog' ? .55 + cover / 200 : .48 + cover / 220;
    const complexity = isMobileGPU ? .56 : 1;
    const cloudCount = Math.round(base * coverageScale * state.sky.quality * complexity);
    state.sky.clouds = Array.from({ length: cloudCount }, (_, i) => ({ x: Math.random() * width, y: height * (.14 + Math.random() * .52), scale: .55 + Math.random() * 1.9, speed: (.012 + Math.random() * .035) * (i % 2 ? 1 : -1), alpha: .025 + Math.random() * .09, layer: Math.random() }));
    const mobileParticleScale = isMobileGPU ? .55 : 1;
    const particleCount = Math.round(({ rain: 115, storm: 135, snow: 58, fog: 14, sunny: 12, cloudy: 10 }[type] || 10) * state.sky.quality * mobileParticleScale);
    state.sky.particles = Array.from({ length: particleCount }, () => ({ x: Math.random() * width, y: Math.random() * height, speed: .5 + Math.random() * 2.2, size: .6 + Math.random() * 2.2, drift: (Math.random() - .5) * 1.4, length: 7 + Math.random() * 20, phase: Math.random() * Math.PI * 2, alpha: .14 + Math.random() * .4 }));

    state.sky.palette = skyPalette();
    state.sky.backgroundGradient = ctx.createLinearGradient(0, 0, 0, height);
    state.sky.backgroundGradient.addColorStop(0, state.sky.palette[0]);
    state.sky.backgroundGradient.addColorStop(.56, state.sky.palette[1]);
    state.sky.backgroundGradient.addColorStop(1, state.sky.palette[2]);
    state.sky.atmosphericGradient = ctx.createLinearGradient(0, height * .36, 0, height);
    state.sky.atmosphericGradient.addColorStop(0, 'rgba(255,226,188,0)');
    state.sky.atmosphericGradient.addColorStop(.69, state.sky.night ? 'rgba(145,158,214,.06)' : 'rgba(255,227,200,.11)');
    state.sky.atmosphericGradient.addColorStop(1, state.sky.night ? 'rgba(13,22,44,.32)' : 'rgba(54,65,73,.25)');
    const horizonY = height * .82;
    const snow = type === 'snow';
    state.sky.horizonBackGradient = ctx.createLinearGradient(0, horizonY - 80, 0, height);
    state.sky.horizonBackGradient.addColorStop(0, snow ? '#c5d9e5' : state.sky.night ? '#465574' : '#8599a3');
    state.sky.horizonBackGradient.addColorStop(1, snow ? '#8099a9' : state.sky.night ? '#131d34' : '#314353');
    state.sky.horizonFrontGradient = snow ? '#d9e6ec' : state.sky.night ? '#10192b' : '#283d4a';
    const dayPhase = mapDaylight();
    const sunX = width * (.07 + dayPhase * .86), sunY = height * (.52 - Math.sin(dayPhase * Math.PI) * .42);
    const sunRadius = Math.max(29, Math.min(58, window.innerWidth * .055));
    state.sky.sunGlowGradient = ctx.createRadialGradient(sunX, sunY, sunRadius * .1, sunX, sunY, sunRadius * 3.8);
    state.sky.sunGlowGradient.addColorStop(0, type === 'sunny' ? 'rgba(255,224,173,.36)' : 'rgba(255,221,171,.18)');
    state.sky.sunGlowGradient.addColorStop(.4, 'rgba(255,209,157,.08)');
    state.sky.sunGlowGradient.addColorStop(1, 'rgba(255,209,157,0)');
    state.sky.sunDiskGradient = ctx.createRadialGradient(sunX - sunRadius * .28, sunY - sunRadius * .34, sunRadius * .04, sunX, sunY, sunRadius);
    state.sky.sunDiskGradient.addColorStop(0, '#fff9e7');
    state.sky.sunDiskGradient.addColorStop(.48, '#ffe7b8');
    state.sky.sunDiskGradient.addColorStop(1, '#f6bd84');
    const moonX = width * .77, moonY = height * .22;
    const moonRadius = Math.max(22, Math.min(43, width * .04));
    state.sky.moonGlowGradient = ctx.createRadialGradient(moonX, moonY, 2, moonX, moonY, moonRadius * 3.3);
    state.sky.moonGlowGradient.addColorStop(0, 'rgba(202,217,255,.24)');
    state.sky.moonGlowGradient.addColorStop(1, 'rgba(172,191,255,0)');
    for (const cloud of state.sky.clouds) {
      const scale = cloud.scale * (width < 600 ? .8 : 1.25);
      const cloudHeight = 27 * scale;
      const storm = type === 'storm', night = state.sky.night;
      cloud.gradient = ctx.createLinearGradient(0, cloud.y - cloudHeight, 0, cloud.y + cloudHeight);
      cloud.gradient.addColorStop(0, storm ? `rgba(146,157,187,${cloud.alpha * .9})` : night ? `rgba(164,183,220,${cloud.alpha})` : `rgba(244,246,241,${cloud.alpha})`);
      cloud.gradient.addColorStop(1, storm ? `rgba(57,70,97,${cloud.alpha * 2.6})` : night ? `rgba(84,105,148,${cloud.alpha * 1.9})` : `rgba(137,164,188,${cloud.alpha * 1.8})`);
    }
    state.sky.fogTexture = null;
    if (type === 'fog') {
      const fogCanvas = document.createElement('canvas');
      fogCanvas.width = 128; fogCanvas.height = 80;
      const fogContext = fogCanvas.getContext('2d');
      if (fogContext) {
        const fog = fogContext.createRadialGradient(64, 40, 4, 64, 40, 64);
        fog.addColorStop(0, 'rgba(235,239,236,.075)'); fog.addColorStop(1, 'rgba(235,239,236,0)');
        fogContext.fillStyle = fog; fogContext.fillRect(0, 0, 128, 80);
        state.sky.fogTexture = fogCanvas;
      }
    }

    ctx.clearRect(0, 0, width, height);
    cancelAnimationFrame(state.sky.raf);
    state.sky.raf = 0;
    state.sky.last = 0;
    state.sky.lastRafTime = 0;
    state.sky.frameAccumulator = 0;
    if (!prefersReducedMotion && !document.hidden) skyAnimate();
    else skyFrame(performance.now(), true);
  }
  function skyPalette() {
    const night = state.sky.night;
    if (night) return ['#081024', '#17243b', '#44495f'];
    const phase = mapDaylight();
    const dawn = phase < .18, dusk = phase > .82;
    if (dawn || dusk) {
      const warm = { sunny: ['#506b91', '#a8899d', '#edb58f'], cloudy: ['#596b80', '#9b9ca9', '#c7a99e'], rain: ['#364a67', '#6e718b', '#b08e8b'], storm: ['#171f35', '#494963', '#886d79'], snow: ['#6e819b', '#a9adb9', '#d2c8c1'], fog: ['#718291', '#a8aaaF', '#d1c0b5'] };
      return warm[state.sky.type] || warm.sunny;
    }
    return ({ sunny: ['#315f88', '#78a8c4', '#dfbda1'], cloudy: ['#526777', '#8499a6', '#bbc0be'], rain: ['#24384e', '#536a80', '#86929b'], storm: ['#101a2c', '#303a50', '#646779'], snow: ['#607a8d', '#9eb2c2', '#d2d9de'], fog: ['#657787', '#a8b4bd', '#d3d7d5'] }[state.sky.type] || ['#182b43', '#4d6c8e', '#93a8bb']);
  }
  function mapDaylight() {
    const sunrise = state.weather?.daily?.sunrise?.[currentDailyIndex()];
    const sunset = state.weather?.daily?.sunset?.[currentDailyIndex()];
    if (!sunrise || !sunset) return .57;
    const minute = minuteInLocationTimezone(), rise = minuteOf(sunrise), set = minuteOf(sunset);
    return Math.max(0, Math.min(1, (minute - rise) / Math.max(1, set - rise)));
  }
  function skyFrame(time, staticOnly = false) {
    const ctx = state.sky.context;
    if (!ctx) return;
    const width = state.sky.width, height = state.sky.height;
    if (!width || !height) return;
    const elapsed = state.sky.last ? Math.min(60, time - state.sky.last) / 16.67 : 1;
    state.sky.last = time;
    ctx.clearRect(0, 0, width, height);
    const isNight = state.sky.night;
    const dayPhase = mapDaylight();
    const sunX = width * (.07 + dayPhase * .86);
    const sunY = height * (.52 - Math.sin(dayPhase * Math.PI) * .42);
    if (isNight) drawStars(ctx, width, height, time);
    else if (state.sky.type !== 'storm' && state.sky.type !== 'fog') drawSun(ctx, sunX, sunY, time, state.sky.type);
    ctx.fillStyle = state.sky.atmosphericGradient;
    ctx.fillRect(0, height * .3, width, height * .7);
    if (state.sky.type !== 'sunny' || Number(state.weather?.current?.cloud_cover || 0) > 25) drawClouds(ctx, width, height, elapsed);
    drawHorizon(ctx, width, height);
    drawParticles(ctx, width, height, elapsed, time);
    if (state.sky.type === 'storm') drawLightning(ctx, width, height, time);
    if (!staticOnly && !document.hidden && !prefersReducedMotion) state.sky.raf = requestAnimationFrame(skyAnimate);
    state.sky.frame++;
  }
  function drawSun(ctx, x, y, time, type) {
    const radius = Math.max(29, Math.min(58, window.innerWidth * .055));
    const pulse = 1 + Math.sin(time * .0003) * .015;
    ctx.fillStyle = state.sky.sunGlowGradient;
    ctx.beginPath(); ctx.arc(x, y, radius * 3.8, 0, Math.PI * 2); ctx.fill();
    ctx.save(); ctx.translate(x, y); ctx.rotate(time * .000025);
    for (let i = 0; i < sunRayGeometry.length; i++) {
      const ray = sunRayGeometry[i];
      const rayLength = radius * (ray.length + Math.sin(time * .0008 + i) * .035);
      ctx.strokeStyle = `rgba(255,232,197,${.07 + Math.sin(time * .0007 + i) * .025})`;
      ctx.lineWidth = i % 2 ? 1 : 1.5;
      ctx.beginPath(); ctx.moveTo(ray.x * radius * 1.23, ray.y * radius * 1.23); ctx.lineTo(ray.x * rayLength, ray.y * rayLength); ctx.stroke();
    }
    ctx.restore();
    ctx.fillStyle = state.sky.sunDiskGradient;
    ctx.beginPath(); ctx.arc(x, y, radius * pulse, 0, Math.PI * 2); ctx.fill();
  }
  function drawStars(ctx, width, height, time) {
    const amount = Math.round(94 * state.sky.quality);
    const cloudCover = Number(state.weather?.current?.cloud_cover || 0) / 100;
    for (let i = 0; i < amount; i++) {
      const x = (i * 139.73) % width;
      const y = (i * 67.11) % (height * .68);
      const twinkle = .18 + (Math.sin(time * .0005 + i * 4) + 1) * .23;
      ctx.fillStyle = `rgba(225,235,255,${Math.max(.025, twinkle * (1 - cloudCover * .78))})`;
      ctx.beginPath(); ctx.arc(x, y, i % 11 === 0 ? 1.15 : .65, 0, Math.PI * 2); ctx.fill();
    }
    const moonX = width * .77, moonY = height * .22, r = Math.max(22, Math.min(43, width * .04));
    ctx.fillStyle = state.sky.moonGlowGradient;
    ctx.beginPath(); ctx.arc(moonX, moonY, r * 3.3, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#e1e8fb'; ctx.beginPath(); ctx.arc(moonX, moonY, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(117,134,181,.2)'; ctx.beginPath(); ctx.arc(moonX + r * .34, moonY - r * .19, r * .88, 0, Math.PI * 2); ctx.fill();
  }
  function drawClouds(ctx, width, height, elapsed) {
    const windSpeed = numberOrNull(state.weather?.current?.wind_speed_10m) || 0;
    const windDirection = numberOrNull(state.weather?.current?.wind_direction_10m) || 0;
    const windX = Math.cos((windDirection + 180) * Math.PI / 180) * Math.min(.2, windSpeed / 180);
    for (const cloud of state.sky.clouds) {
      cloud.x += (cloud.speed + windX) * elapsed;
      if (cloud.x > width + 240) cloud.x = -240;
      if (cloud.x < -240) cloud.x = width + 240;
      const scale = cloud.scale * (width < 600 ? .8 : 1.25);
      const x = cloud.x, y = cloud.y, w = 102 * scale, h = 27 * scale;
      ctx.fillStyle = cloud.gradient;
      ctx.beginPath();
      ctx.ellipse(x, y, w * .62, h * .53, 0, 0, Math.PI * 2);
      ctx.ellipse(x - w * .28, y + h * .02, w * .3, h * .52, 0, 0, Math.PI * 2);
      ctx.ellipse(x + w * .18, y - h * .32, w * .32, h * .7, 0, 0, Math.PI * 2);
      ctx.ellipse(x + w * .48, y + h * .03, w * .29, h * .48, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  function drawHorizon(ctx, width, height) {
    const y = height * .82;
    ctx.save();
    const snow = state.sky.type === 'snow';
    ctx.globalAlpha = state.sky.type === 'sunny' ? .23 : .34;
    ctx.fillStyle = state.sky.horizonBackGradient; ctx.beginPath(); ctx.moveTo(0, y + 22); ctx.bezierCurveTo(width * .17, y - 74, width * .29, y + 35, width * .46, y - 35); ctx.bezierCurveTo(width * .61, y - 100, width * .75, y + 28, width, y - 42); ctx.lineTo(width, height); ctx.lineTo(0, height); ctx.closePath(); ctx.fill();
    ctx.globalAlpha = .22;
    ctx.fillStyle = state.sky.horizonFrontGradient; ctx.beginPath(); ctx.moveTo(0, y + 56); ctx.bezierCurveTo(width * .18, y + 9, width * .25, y + 76, width * .49, y + 26); ctx.bezierCurveTo(width * .66, y - 10, width * .8, y + 89, width, y + 20); ctx.lineTo(width, height); ctx.lineTo(0, height); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  function drawParticles(ctx, width, height, elapsed, time) {
    const type = state.sky.type;
    const windSpeed = numberOrNull(state.weather?.current?.wind_speed_10m) || 0;
    const windDirection = numberOrNull(state.weather?.current?.wind_direction_10m) || 0;
    const windDrift = Math.sin((windDirection + 180) * Math.PI / 180) * Math.min(4.2, windSpeed / 13);
    ctx.save();
    if (type === 'rain' || type === 'storm') {
      ctx.strokeStyle = type === 'storm' ? 'rgba(198,220,247,.33)' : 'rgba(207,229,247,.3)';
      ctx.lineWidth = .8;
      for (const p of state.sky.particles) {
        p.y += (8 + p.speed * 7) * elapsed;
        p.x += (p.drift * .28 + windDrift * .48 + (type === 'storm' ? -1.7 : -.8)) * elapsed;
        if (p.y > height + 30) { p.y = -30; p.x = Math.random() * width; }
        if (p.x < -20) p.x = width + 10;
        ctx.globalAlpha = p.alpha;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.length * .18, p.y + p.length); ctx.stroke();
      }
      ctx.globalAlpha = .18;
      for (let i = 0; i < 5; i++) {
        const rippleX = (i * width / 5 + (time * .014) % (width / 5)) % width;
        const rippleY = height * (.83 + (i % 3) * .045);
        const radius = 3 + ((time / 950 + i * 8) % 9);
        ctx.strokeStyle = 'rgba(219,239,250,.42)'; ctx.lineWidth = .7;
        ctx.beginPath(); ctx.ellipse(rippleX, rippleY, radius * 1.7, radius * .36, 0, 0, Math.PI * 2); ctx.stroke();
      }
    } else if (type === 'snow') {
      for (const p of state.sky.particles) {
        p.y += p.speed * elapsed;
        p.x += (Math.sin(time * .0006 + p.phase) * .55 + p.drift * .28 + windDrift) * elapsed;
        if (p.y > height + 6) { p.y = -5; p.x = Math.random() * width; }
        if (p.x > width) p.x = 0; if (p.x < 0) p.x = width;
        ctx.globalAlpha = p.alpha;
        ctx.fillStyle = '#eff8ff'; ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill();
      }
    } else if (type === 'fog') {
      for (const p of state.sky.particles) {
        p.x += p.speed * .45 * elapsed;
        if (p.x > width + 150) p.x = -100;
        if (state.sky.fogTexture) ctx.drawImage(state.sky.fogTexture, p.x - 120, p.y - 70, 240, 140);
      }
    } else if (type === 'sunny' && !state.sky.night) {
      for (const p of state.sky.particles) {
        const x = (p.x + time * .004 * p.speed) % width;
        const y = p.y * .77;
        ctx.globalAlpha = .14 + Math.sin(time * .001 + p.phase) * .08;
        ctx.fillStyle = '#fff1d7'; ctx.beginPath(); ctx.arc(x, y, p.size * .6, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.restore();
  }
  function drawLightning(ctx, width, height, time) {
    if (!state.sky.lastLightning) state.sky.lastLightning = time + 5000 + Math.random() * 9000;
    if (time > state.sky.lastLightning) {
      state.sky.lightningUntil = time + 115 + Math.random() * 100;
      state.sky.lastLightning = time + 9000 + Math.random() * 14000;
    }
    if (time < state.sky.lightningUntil) {
      ctx.fillStyle = `rgba(207,215,255,${.16 + Math.random() * .14})`;
      ctx.fillRect(0, 0, width, height);
      ctx.strokeStyle = 'rgba(221,229,255,.78)'; ctx.lineWidth = 1.5; ctx.shadowColor = '#cad8ff'; ctx.shadowBlur = 12;
      const x = width * (.28 + Math.random() * .5); const y = height * .1;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - 12, y + height * .12); ctx.lineTo(x + 5, y + height * .15); ctx.lineTo(x - 9, y + height * .29); ctx.stroke(); ctx.shadowBlur = 0;
    }
  }
  function skyAnimate(time) {
    if (document.hidden || prefersReducedMotion) { state.sky.raf = 0; return; }
    const now = time || performance.now();
    const callbackDelta = state.sky.lastRafTime ? Math.min(100, now - state.sky.lastRafTime) : 1000 / 60;
    state.sky.lastRafTime = now;
    state.sky.frameAccumulator += callbackDelta;
    if (state.sky.last && now - state.sky.last > 24) state.sky.slowFrames++; else state.sky.slowFrames = Math.max(0, state.sky.slowFrames - 1);
    if (state.sky.slowFrames > 45 && state.sky.quality > .4) {
      state.sky.quality = Math.max(.4, state.sky.quality * .75);
      skySetup();
      return;
    }
    const frameInterval = 1000 / 60;
    if (!state.sky.last || state.sky.frameAccumulator >= frameInterval) {
      state.sky.frameAccumulator %= frameInterval;
      skyFrame(now);
    } else state.sky.raf = requestAnimationFrame(skyAnimate);
  }

  // Small raster map, centered on the selected coordinates and capped to RainViewer's current zoom range.
  function project(lat, lon, zoom) {
    const world = 256 * 2 ** zoom;
    const clampedLat = Math.max(-85.0511, Math.min(85.0511, lat));
    const x = (lon + 180) / 360 * world;
    const sin = Math.sin(clampedLat * Math.PI / 180);
    const y = (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * world;
    return { x, y, world };
  }
  function unproject(x, y, zoom) {
    const world = 256 * 2 ** zoom;
    const wrappedX = ((x % world) + world) % world;
    const clampedY = Math.max(0, Math.min(world, y));
    const lon = wrappedX / world * 360 - 180;
    const n = Math.PI - 2 * Math.PI * clampedY / world;
    const lat = 180 / Math.PI * Math.atan(Math.sinh(n));
    return { lat, lon };
  }
  function resizeMap() {
    const canvas = $('#radarCanvas');
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return;
    const dpr = Math.min(window.devicePixelRatio || 1, isLowMemory ? 1 : isMobileGPU ? 1.2 : 1.5);
    state.mapSize = { width: rect.width, height: rect.height, dpr };
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    drawMap();
  }
  function imageFor(url) {
    if (state.tileCache.has(url)) return state.tileCache.get(url);
    const img = new Image();
    const entry = { img, ready: false, failed: false };
    img.decoding = 'async';
    img.onload = () => { entry.ready = true; if (state.view === 'map') scheduleMapDraw(); };
    img.onerror = () => { entry.failed = true; };
    img.src = url;
    state.tileCache.set(url, entry);
    if (state.tileCache.size > 220) {
      const first = state.tileCache.keys().next().value;
      state.tileCache.delete(first);
    }
    return entry;
  }
  function scheduleMapDraw() {
    if (state.mapDrawRaf) return;
    state.mapDrawRaf = requestAnimationFrame(() => {
      state.mapDrawRaf = 0;
      drawMap();
    });
  }
  function drawMap() {
    const canvas = $('#radarCanvas');
    if (!canvas || !state.mapSize.width) return;
    const { width, height, dpr } = state.mapSize;
    const ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const isDayMap = isLocationDaylight();
    ctx.fillStyle = isDayMap ? '#e8f0f6' : '#172538'; ctx.fillRect(0, 0, width, height);
    const z = state.radarZoom;
    const center = project(state.mapCenter.lat, state.mapCenter.lon, z);
    const tilePx = 256;
    const left = width / 2 - center.x;
    const top = height / 2 - center.y;
    const firstX = Math.floor((center.x - width / 2) / tilePx);
    const lastX = Math.floor((center.x + width / 2) / tilePx);
    const firstY = Math.max(0, Math.floor((center.y - height / 2) / tilePx));
    const lastY = Math.min(2 ** z - 1, Math.floor((center.y + height / 2) / tilePx));
    const n = 2 ** z;
    const basemapStyle = isDayMap ? 'light_all' : 'dark_all';
    let tilesReady = 0;
    const currentFrame = state.radarFrames[state.radarIndex] || state.radarFrames[state.radarFrames.length - 1];
    for (let x = firstX; x <= lastX; x++) {
      const wrappedX = ((x % n) + n) % n;
      for (let y = firstY; y <= lastY; y++) {
        const px = left + x * tilePx;
        const py = top + y * tilePx;
        const baseUrl = 'https://basemaps.cartocdn.com/' + basemapStyle + '/' + z + '/' + wrappedX + '/' + y + '.png?key=' + encodeURIComponent(CARTO_BASEMAP_KEY);
        const base = imageFor(baseUrl);
        if (base.ready) { ctx.drawImage(base.img, px, py, tilePx, tilePx); tilesReady++; }
        if (currentFrame && state.radarHost) {
          const radarUrl = state.radarHost + currentFrame.path + '/256/' + z + '/' + wrappedX + '/' + y + '/' + RADAR_TILE_COLOR + '/1_0.png';
          const radar = imageFor(radarUrl);
          if (radar.ready) { ctx.drawImage(radar.img, px, py, tilePx, tilePx); tilesReady++; }
        }
      }
    }
    // The location marker is centered because the map pans around the selected coordinate.
    const cx = width / 2, cy = height / 2;
    ctx.save();
    ctx.shadowColor = isDayMap ? 'rgba(31,112,180,.58)' : 'rgba(125,198,252,.8)'; ctx.shadowBlur = 13;
    ctx.fillStyle = isDayMap ? '#287eb8' : '#c4e8ff'; ctx.beginPath(); ctx.arc(cx, cy, 4.2, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0; ctx.strokeStyle = isDayMap ? 'rgba(28,112,176,.72)' : 'rgba(191,229,255,.8)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(cx, cy, 10, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
    const loading = $('#radarLoading');
    if (tilesReady > 0 || !state.radarFrames.length) loading.hidden = true;
    if (!state.radarFrames.length && state.radarFetchTime) {
      $('#radarStatus').textContent = 'Radar frames unavailable';
    }
  }
  function zoomMap(delta) {
    state.radarZoom = Math.max(2, Math.min(7, state.radarZoom + delta));
    drawMap();
  }
  function setupMapEvents() {
    const canvas = $('#radarCanvas');
    canvas.addEventListener('pointerdown', event => {
      canvas.setPointerCapture(event.pointerId);
      canvas.classList.add('dragging');
      const center = project(state.mapCenter.lat, state.mapCenter.lon, state.radarZoom);
      state.mapDragging = { x: event.clientX, y: event.clientY, centerX: center.x, centerY: center.y, moved: false };
    });
    canvas.addEventListener('pointermove', event => {
      if (!state.mapDragging) return;
      const dx = event.clientX - state.mapDragging.x, dy = event.clientY - state.mapDragging.y;
      if (Math.abs(dx) + Math.abs(dy) > 2) state.mapDragging.moved = true;
      const pos = unproject(state.mapDragging.centerX - dx, state.mapDragging.centerY - dy, state.radarZoom);
      state.mapCenter = pos;
      scheduleMapDraw();
    });
    const end = () => { state.mapDragging = null; canvas.classList.remove('dragging'); };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    canvas.addEventListener('wheel', event => { event.preventDefault(); zoomMap(event.deltaY < 0 ? 1 : -1); }, { passive: false });
  }
  async function loadRadar(force = false) {
    if (Date.now() - state.radarFetchTime < 90000 && state.radarFrames.length && !force) { drawMap(); return; }
    $('#radarLoading').hidden = false;
    $('#radarStatus').textContent = 'Fetching recent radar…';
    $('#radarRefresh').classList.add('spinning');
    try {
      // RainViewer's public Weather Maps endpoint requires no API key.
      const data = await fetchJSON(RADAR_METADATA_URL, { timeout: 12000, cache: 'no-cache' });
      const host = new URL(String(data.host || ''));
      if (host.protocol !== 'https:' || !(host.hostname === 'rainviewer.com' || host.hostname.endsWith('.rainviewer.com'))) {
        throw new Error('Unexpected radar host');
      }
      const frames = (Array.isArray(data.radar?.past) ? data.radar.past : [])
        .filter(frame => frame && Number.isFinite(Number(frame.time)) && typeof frame.path === 'string' && frame.path.startsWith('/v2/radar/') && frame.path.length > 10 && !frame.path.slice(10).includes('/'))
        .sort((a, b) => Number(a.time) - Number(b.time));
      state.radarHost = host.origin;
      state.radarFrames = frames;
      state.radarFetchTime = Date.now();
      state.radarIndex = frames.length - 1;
      const range = $('#radarRange');
      range.min = '0';
      range.max = String(Math.max(0, frames.length - 1));
      range.value = String(Math.max(0, state.radarIndex));
      $('#radarStatus').textContent = frames.length ? frames.length + ' recent radar frames' : 'No recent frames available';
      drawTimeline();
      drawMap();
      if (!frames.length) $('#radarLoading').hidden = true;
    } catch (_) {
      state.radarFetchTime = Date.now();
      $('#radarStatus').textContent = 'Radar service unavailable';
      $('#radarLoading').hidden = true;
      toast('Recent radar data could not be reached. The public feed does not need a key.', 'error');
    } finally { $('#radarRefresh').classList.remove('spinning'); }
  }
  function drawTimeline() {
    $('#timelineFrames').innerHTML = state.radarFrames.map((_, i) => `<span class="${i === state.radarIndex ? 'selected' : ''}"></span>`).join('');
    updateRadarTimeline();
  }
  function updateRadarTimeline() {
    const frame = state.radarFrames[state.radarIndex];
    $('#radarRange').value = String(Math.max(0, state.radarIndex));
    $('#timelineFrames').querySelectorAll('span').forEach((el, index) => el.classList.toggle('selected', index <= state.radarIndex));
    $('#radarFrameTime').textContent = frame?.time ? new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date(frame.time * 1000)) : '—';
  }
  function startRadarPlayback() {
    if (state.radarFrames.length < 2) { toast('Radar playback needs at least two available frames.'); return; }
    state.radarPlaying = true;
    $('#radarPlay').classList.add('is-playing');
    $('#radarPlay').setAttribute('aria-label', 'Pause radar timeline');
    $('#radarPlay').innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h4v14H7zM14 5h4v14h-4z"/></svg>';
    state.radarTimer = setInterval(() => {
      state.radarIndex = (state.radarIndex + 1) % state.radarFrames.length;
      updateRadarTimeline(); drawMap();
    }, 650);
  }
  function stopRadarPlayback() {
    state.radarPlaying = false;
    clearInterval(state.radarTimer);
    $('#radarPlay').classList.remove('is-playing');
    $('#radarPlay').setAttribute('aria-label', 'Play radar timeline');
    $('#radarPlay').innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m8 5 12 7-12 7V5Z"/></svg>';
  }

  initialize();
})();
