# Contributing to AR WEATHER

Thanks for helping improve AR WEATHER. Keep changes focused, accessible, mobile-first, and compatible with the static PWA deployment.

## Local development

```sh
python3 -m http.server 8080
```

Open `http://localhost:8080`. A secure context (localhost or HTTPS) is required for geolocation and service workers.

## Before opening a pull request

- Test the home, hourly, weekly, details, radar, saved locations, and settings views.
- Confirm that the supplied Swiss Alps video still loads from `assets/videos/swiss-alps-day-night.mp4`.
- Check mobile layout and keyboard/focus accessibility.
- Run `node --check app.js` and `node --check` for any changed JavaScript module.
- Run `git diff --check`.
- Do not commit API keys, local Gradle files, APK build output, or downloaded source media outside the documented asset paths.

## Pull requests

Describe the user-facing change, list verification steps, and include before/after screenshots for visual changes. Use small, descriptive commits such as `Improve forecast loading state` or `Fix wallpaper calibration persistence`.
