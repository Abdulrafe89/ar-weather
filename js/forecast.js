export function nextHours(weather, count = 24) {
  const hourly = weather?.hourly || {};
  return (hourly.time || []).slice(0, count).map((time, index) => ({
    time,
    temperature: hourly.temperature_2m?.[index],
    apparentTemperature: hourly.apparent_temperature?.[index],
    precipitationProbability: hourly.precipitation_probability?.[index],
    weatherCode: hourly.weather_code?.[index],
    windSpeed: hourly.wind_speed_10m?.[index],
    windDirection: hourly.wind_direction_10m?.[index]
  }));
}

export function sevenDaySummary(weather) {
  const daily = weather?.daily || {};
  return (daily.time || []).map((date, index) => ({
    date,
    weatherCode: daily.weather_code?.[index],
    high: daily.temperature_2m_max?.[index],
    low: daily.temperature_2m_min?.[index],
    precipitationProbability: daily.precipitation_probability_max?.[index],
    sunrise: daily.sunrise?.[index],
    sunset: daily.sunset?.[index]
  }));
}
