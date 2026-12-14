export const DEFAULT_TIMELINE_MARKERS = Object.freeze({ sunrise: 0.55, morning: 0.64, afternoon: 0.76, goldenHour: 0.86, sunset: 0.93, night: 0.99 });
export function timeParts(date = new Date(), timezone = Intl.DateTimeFormat().resolvedOptions().timeZone) { try { const parts = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(date).reduce((acc, part) => (acc[part.type] = part.value, acc), {}); return { year: Number(parts.year), month: Number(parts.month), day: Number(parts.day), hour: Number(parts.hour), minute: Number(parts.minute), second: Number(parts.second) }; } catch (_) { return { year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate(), hour: date.getHours(), minute: date.getMinutes(), second: date.getSeconds() }; } }
export function localMinute(date, timezone) { const parts = timeParts(date, timezone); return parts.hour * 60 + parts.minute + parts.second / 60; }
export function minutesFromISO(value) { const match = String(value || '').match(/T(\d{2}):(\d{2})/); return match ? Number(match[1]) * 60 + Number(match[2]) : null; }
export function wallpaperPhase({ now = new Date(), timezone, sunrise, sunset } = {}) {
  const sunriseMinute = minutesFromISO(sunrise) ?? 360;
  const sunsetMinute = minutesFromISO(sunset) ?? 1080;
  const current = localMinute(now, timezone);
  if (sunsetMinute <= sunriseMinute) return current >= 360 && current < 1080 ? 'day' : 'night';
  if (current < sunriseMinute || current >= sunsetMinute) return 'night';
  const transition = Math.min(120, Math.max(30, (sunsetMinute - sunriseMinute) / 4));
  if (current < sunriseMinute + transition) return 'dawn';
  if (current >= sunsetMinute - transition) return 'evening';
  return 'day';
}
function interpolate(value, start, end, startPosition, endPosition) { return end <= start ? endPosition : startPosition + ((value - start) / (end - start)) * (endPosition - startPosition); }
export function mapLocalTimeToVideo({ now = new Date(), timezone, sunrise, sunset, duration, markers = DEFAULT_TIMELINE_MARKERS } = {}) {
  const safeDuration = Number(duration); if (!Number.isFinite(safeDuration) || safeDuration <= 0) return 0;
  let sunriseMinute = minutesFromISO(sunrise), sunsetMinute = minutesFromISO(sunset); if (sunriseMinute === null || sunsetMinute === null) { sunriseMinute = 6 * 60; sunsetMinute = 18 * 60; }
  const current = localMinute(now, timezone), morning = Math.min(sunsetMinute - 60, sunriseMinute + 120), afternoon = sunriseMinute + (sunsetMinute - sunriseMinute) * 0.58, golden = Math.max(morning, sunsetMinute - 120), afterSunset = sunsetMinute + 120;
  let position;
  if (current < sunriseMinute) position = markers.night;
  else if (current < morning) position = interpolate(current, sunriseMinute, morning, markers.sunrise, markers.morning);
  else if (current < afternoon) position = interpolate(current, morning, afternoon, markers.morning, markers.afternoon);
  else if (current < golden) position = interpolate(current, afternoon, golden, markers.afternoon, markers.goldenHour);
  else if (current < sunsetMinute) position = interpolate(current, golden, sunsetMinute, markers.goldenHour, markers.sunset);
  else if (current < afterSunset) position = interpolate(current, sunsetMinute, afterSunset, markers.sunset, markers.night);
  else position = markers.night;
  return Math.min(1, Math.max(0, position)) * safeDuration;
}
export function formatTimeForZone(date, timezone, use24Hour = false) { try { return new Intl.DateTimeFormat(undefined, { timeZone: timezone, hour: 'numeric', minute: '2-digit', hour12: !use24Hour }).format(date); } catch (_) { return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: !use24Hour }); } }
