# AR WEATHER

<p align="center">
  <img src="logo.png" alt="AR WEATHER logo" width="112">
</p>

<p align="center"><strong>Weather, made visible.</strong><br>Premium real-time weather with a sunrise-aware Swiss Alps background.</p>

<p align="center">
  <a href="https://github.com/Abdulrafe89/ar-weather/actions/workflows/android-apk.yml"><img src="https://github.com/Abdulrafe89/ar-weather/actions/workflows/android-apk.yml/badge.svg" alt="Android APK build"></a>
  <a href="manifest.webmanifest"><img src="https://img.shields.io/badge/PWA-installable-7dd3fc" alt="Installable PWA"></a>
  <a href="https://open-meteo.com/"><img src="https://img.shields.io/badge/data-Open--Meteo-5eead4" alt="Open-Meteo data"></a>
  <a href="https://github.com/Abdulrafe89/ar-weather/releases"><img src="https://img.shields.io/github/v/release/Abdulrafe89/ar-weather?display_name=tag&sort=semver" alt="Latest release"></a>
</p>

AR WEATHER is a mobile-first weather PWA and Android wrapper built around live Open-Meteo data. It combines a liquid-glass interface, real forecast and air-quality readings, recent RainViewer radar, saved places, and a location-aware Swiss Alps wallpaper. A generated daytime Alps image is used from local sunrise to sunset; the supplied day-to-night video is used at night.

## Product preview

<p align="center">
  <img src="assets/screenshots/ar-weather-main-dashboard.jpg" alt="AR WEATHER current weather dashboard" width="330">
</p>

The five screenshots below are the original JPEGs supplied for this project. They are preserved in `/sdcard/Download/AR Creator/` and copied byte-for-byte into `assets/screenshots/` for the repository showcase.

## Screenshots

| Current conditions | Forecast overview |
| --- | --- |
| <img src="assets/screenshots/ar-weather-main-dashboard.jpg" alt="Current weather dashboard" width="320"> | <img src="assets/screenshots/forecast-overview.jpg" alt="Hourly and seven-day forecast overview" width="320"> |

| Air quality and alerts | Weekly temperature trends |
| --- | --- |
| <img src="assets/screenshots/air-quality-and-alerts.jpg" alt="Air quality and weather alerts" width="320"> | <img src="assets/screenshots/weekly-temperature-trends.jpg" alt="Weekly temperature trend chart" width="320"> |

| Detailed forecast |
| --- |
| <img src="assets/screenshots/detailed-forecast.jpg" alt="Detailed daily and hourly forecast" width="320"> |

The supplied set does not contain a radar screenshot; the radar screen remains a live in-app feature backed by RainViewer.

## Run

Serve this folder from a local or HTTPS web server. Geolocation and service workers require a secure context (HTTPS or localhost). For example, from this folder:

```sh
python3 live_server.py --port 8080
```

Then open `http://localhost:8080` on the device or browser. Open tabs reload automatically after you edit a project file. Search works without location permission. For a plain static server without live reload, use `python3 -m http.server 8080`.

## Install on Android without an SDK

In Termux, run `cd /storage/emulated/0/Download/ar-weather && python3 live_server.py --port 8080 --bind 127.0.0.1`. Open `http://localhost:8080` in Chrome, then choose **More → Install app** (or **Install and create shortcut**) to add AR WEATHER to the launcher. This installs the PWA; it does not export a standalone `.apk` file.

## Supplied Swiss Alps wallpaper

The daytime background is `assets/images/swiss-alps-daytime.png`. At night, the app uses the supplied source video `assets/videos/swiss-alps-day-night.mp4` as a full-screen, muted HTML5 wallpaper. The wallpaper engine follows the selected city's timezone, sunrise and sunset and pauses when the app is hidden.

Timeline positions are intentionally configurable; the engine does not infer that frame 0 or the final frame means sunrise or night. Open **Settings → Wallpaper calibration** to set normalized scene positions for sunrise, afternoon, sunset and night. The saved calibration lives in local storage and is also available through `window.setWallpaperTimeline()`.

## Android wrapper

The Android WebView wrapper is included under `android/`. The web bundle, generated daytime background, music file and supplied MP4 are mirrored into `android/app/src/main/assets/`, so the APK opens the same PWA experience offline from its asset URL. If a Gradle installation is available:

```sh
cd android
gradle assembleDebug
```

The generated debug APK is under `android/app/build/outputs/apk/debug/`. Android Studio can open the `android/` directory directly if Gradle is not installed in Termux.

On Android, open the AR menu → **Set wallpaper** and confirm the system live-wallpaper preview. The native `VideoWallpaperService` plays the same supplied MP4 on the home/lock screen and receives the selected city's timezone, sunrise and sunset from the app.

## GitHub Pages

This is a static site and deploys through .github/workflows/pages.yml on pushes to main. GitHub Pages hosts the PWA frontend only; weather and radar data remain client-side API requests. The live URL will be documented after the first deployment is verified.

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

## Contributing and security

Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request. Report vulnerabilities privately according to [SECURITY.md](SECURITY.md). There is currently no license file in this repository; a license should be added only after the intended license is confirmed.

## Changelog

See [CHANGELOG.md](CHANGELOG.md) for release notes.
