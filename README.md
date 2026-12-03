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

## Android live wallpaper

In the Android APK, first share your location or search for a city in AR WEATHER. Open the **AR** menu, choose **Set wallpaper**, and confirm the Android preview. The mountain lake scene animates on the home screen; its sun, dusk colors, moon, and stars follow the saved location and current time. Choose the home screen or lock screen in Android's preview if your device offers both.

## Live data and offline behavior

The application does not seed sample weather. Until a live response arrives, it shows a location prompt. It stores the latest successful weather, air-quality and alert responses in local browser storage for offline viewing. The service worker caches the app shell; forecast API requests remain live and refresh every 15 minutes while the page is visible, with a refresh when the app returns after a longer pause.

RainViewer currently supplies recent observed radar frames, not a future nowcast. Radar time, map tiles and provider attribution are shown in the radar view. Weather alerts are shown when the U.S. NWS feed supports the selected coordinates; the other regions explain that the feed is not available there.

## Attribution

- Forecast, air quality and geocoding: [Open-Meteo](https://open-meteo.com/)
- Radar: [RainViewer](https://www.rainviewer.com/)
- Map tiles: [CARTO](https://carto.com/attributions) using [OpenStreetMap data](https://www.openstreetmap.org/copyright)
- Device-coordinate place labels: [OpenStreetMap Nominatim](https://operations.osmfoundation.org/policies/nominatim/)
