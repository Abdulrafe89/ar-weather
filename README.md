# AR WEATHER

A mobile-first weather PWA built with HTML, CSS and JavaScript. It uses live Open-Meteo responses for current conditions, hourly and daily forecasts, and air quality; Open-Meteo Geocoding for city search; RainViewer's recent radar tile frames; and the U.S. National Weather Service active-alert feed for U.S. coordinates. Location labels for device coordinates use OpenStreetMap Nominatim reverse geocoding.

## Run

Serve this folder from a local or HTTPS web server. Geolocation and service workers require a secure context (HTTPS or localhost). For example, from this folder:

```sh
python3 -m http.server 8080
```

Then open `http://localhost:8080` on the device or browser. Search works without location permission.

## Install on Android without an SDK

In Termux, run `cd /storage/emulated/0/Download/ar-weather && python3 -m http.server 8080 --bind 127.0.0.1`. Open `http://localhost:8080` in Chrome, then choose **More → Install app** (or **Install and create shortcut**) to add AR WEATHER to the launcher. This installs the PWA; it does not export a standalone `.apk` file.

## Supplied Swiss Alps wallpaper

The app uses the exact source file supplied for this project:

`assets/videos/swiss-alps-day-night.mp4`

It is rendered as a full-screen, muted HTML5 video behind the glass interface. The wallpaper engine reads the MP4 duration from `loadedmetadata`, then maps the selected city's Open-Meteo timezone, sunrise and sunset to a configurable cinematic timeline. It seeks only when the target position changes, pauses when the app is hidden, and supports battery-saving and reduced-motion modes.

Timeline positions are intentionally configurable; the engine does not infer that frame 0 or the final frame means sunrise or night. Open **Settings → Wallpaper calibration** to set normalized scene positions for sunrise, afternoon, sunset and night. The saved calibration lives in local storage and is also available through `window.setWallpaperTimeline()`.

## Android wrapper

The Android WebView wrapper is included under `android/`. The web bundle and supplied MP4 are mirrored into `android/app/src/main/assets/`, so the APK opens the same PWA experience offline from its asset URL. If a Gradle installation is available:

`sh
cd android
gradle assembleDebug
`

The generated debug APK is under `android/app/build/outputs/apk/debug/`. Android Studio can open the `android/` directory directly if Gradle is not installed in Termux.

On Android, open the AR menu → **Set wallpaper** and confirm the system live-wallpaper preview. The native `VideoWallpaperService` plays the same supplied MP4 on the home/lock screen and receives the selected city's timezone, sunrise and sunset from the app.

## Architecture

- `js/weather-api.js` — Open-Meteo forecast, geocoding, air-quality requests, retries and cache helpers.
- `js/location.js` — GPS and saved-location persistence.
- `js/time-sync.js` — timezone-aware local time and normalized video timeline mapping.
- `js/wallpaper-engine.js` — duration-aware video seeking, visibility lifecycle, calibration and public wallpaper controls.
- `js/animations.js` — weather atmosphere state, reduced motion and effect toggles.
- `js/forecast.js` and `js/settings.js` — forecast normalization and preference storage.
- `js/app.js` — module bootstrap and the public wallpaper API; the existing `app.js` remains the main weather UI controller.

## Live data and offline behavior

The application does not seed sample weather. Until a live response arrives, it shows a location prompt. It stores the latest successful weather, air-quality and alert responses in local browser storage for offline viewing. The service worker caches the app shell; forecast API requests remain live and refresh every 15 minutes while the page is visible, with a refresh when the app returns after a longer pause.

RainViewer currently supplies recent observed radar frames, not a future nowcast. Radar time, map tiles and provider attribution are shown in the radar view. Weather alerts are shown when the U.S. NWS feed supports the selected coordinates; the other regions explain that the feed is not available there.

## Attribution

- Forecast, air quality and geocoding: [Open-Meteo](https://open-meteo.com/)
- Radar: [RainViewer](https://www.rainviewer.com/)
- Map tiles: [CARTO](https://carto.com/attributions) using [OpenStreetMap data](https://www.openstreetmap.org/copyright)
- Device-coordinate place labels: [OpenStreetMap Nominatim](https://operations.osmfoundation.org/policies/nominatim/)
