// CampPulse AI 2.0 Non-Sensitive App Shell Service Worker
// STRICT PRIVACY RULE: Never cache /api/ responses, prescriptions, or medical records offline.
const SHELL_CACHE = 'camppulse-shell-v2';
const SHELL_ASSETS = ['/', '/index.html', '/manifest.webmanifest', '/favicon.svg'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) => cache.addAll(SHELL_ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== SHELL_CACHE).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.pathname.startsWith('/api/') || event.request.method !== 'GET') {
    return; // Never intercept API/medical payloads
  }
  event.respondWith(
    fetch(event.request).catch(() => caches.match(event.request))
  );
});
