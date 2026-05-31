const CACHE_NAME = 'bache-radar-tiles-v1';

self.addEventListener('install', () => {
    self.skipWaiting();
});

self.addEventListener('activate', (event) => {
    event.waitUntil(clients.claim());
});

self.addEventListener('fetch', (event) => {
    const url = new URL(event.request.url);

    // Interceptar peticiones de tiles del mapa para guardarlas en caché (Offline Map)
    if (url.hostname.includes('tile.openstreetmap.org')) {
        event.respondWith(
            caches.match(event.request).then((cachedResponse) => {
                // 1. Si la tile ya está descargada, la devolvemos inmediatamente (rápido y offline)
                if (cachedResponse) {
                    return cachedResponse;
                }

                // 2. Si no, la bajamos de internet y la guardamos
                return fetch(event.request).then((networkResponse) => {
                    if (!networkResponse || networkResponse.status !== 200 || (networkResponse.type !== 'basic' && networkResponse.type !== 'cors')) {
                        return networkResponse;
                    }

                    const responseToCache = networkResponse.clone();
                    caches.open(CACHE_NAME).then((cache) => {
                        cache.put(event.request, responseToCache);
                    });

                    return networkResponse;
                }).catch(() => {
                    // Si falla por falta de red y no hay caché, devolvemos un 404 silencioso
                    return new Response('', { status: 404, statusText: 'Offline' });
                });
            })
        );
    }
});
