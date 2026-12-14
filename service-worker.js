const SHELL_CACHE = 'ar-weather-shell-v37';
const SHELL_FILES = ['./index.html', './styles.css', './app.js', './js/app.js', './js/weather-api.js', './js/location.js', './js/time-sync.js', './js/wallpaper-engine.js', './js/animations.js', './js/forecast.js', './js/settings.js', './sw.js', './service-worker.js', './manifest.webmanifest', './manifest.json', './assets/videos/swiss-alps-day-night.mp4', './assets/audio/golden-brown-slowed-loop.mp3', './assets/images/swiss-alps-daytime.png', './logo.png', './icon-192.png', './icon-512.png'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(SHELL_CACHE).then(cache => cache.addAll(SHELL_FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('ar-weather-') && key !== SHELL_CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;

  const cacheNetworkFirst = async () => {
    try {
      const response = await fetch(request, { cache: 'no-cache' });
      if (response.ok) {
        const copy = response.clone();
        await caches.open(SHELL_CACHE).then(cache => cache.put(request, copy));
      }
      return response;
    } catch (error) {
      const cached = await caches.match(request);
      if (cached) return cached;
      throw error;
    }
  };

  if (request.mode === 'navigate') {
    event.respondWith(cacheNetworkFirst().then(response => {
      if (response.ok) caches.open(SHELL_CACHE).then(cache => cache.put('./index.html', response.clone()));
      return response;
    }).catch(() => caches.match('./index.html')));
    return;
  }

  const appSource = ['script', 'style', 'image'].includes(request.destination)
    || /\.(?:webmanifest|json)(?:$|\?)/i.test(url.pathname);
  if (appSource) {
    event.respondWith(cacheNetworkFirst());
    return;
  }

  event.respondWith(caches.match(request).then(cached => {
    if (cached) return cached;
    return fetch(request).then(response => {
      if (response.ok) {
        const copy = response.clone();
        caches.open(SHELL_CACHE).then(cache => cache.put(request, copy));
      }
      return response;
    });
  }));
});
