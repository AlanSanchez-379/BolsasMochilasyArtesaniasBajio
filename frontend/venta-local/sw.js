const CACHE_NAME = "bmab-pos-pwa-v2";
const POS_CORE_ASSETS = [
  "/venta-local/",
  "/venta-local/index.html",
  "/venta-local/manifest.webmanifest",
  "/venta-local/icons/pos-icon-192.png",
  "/venta-local/icons/pos-icon-512.png",
  "/dist/styles.css",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(POS_CORE_ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key.startsWith("bmab-pos-pwa-") && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put("/venta-local/index.html", copy));
          }
          return response;
        })
        .catch(() => caches.match("/venta-local/index.html"))
    );
    return;
  }

  if (url.pathname.startsWith("/venta-local/icons/")) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((response) => {
            if (response.ok) {
              const copy = response.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
            }
            return response;
          })
      )
    );
  }
});

// --- Notificaciones Push en tiempo real (Web Push VAPID) ---
self.addEventListener("push", (event) => {
  let payload = {
    title: "Nueva venta · POS Bajío",
    body: "Se registró una venta en el Punto de Venta.",
    url: "/venta-local/",
    tag: "pos-sale",
  };
  if (event.data) {
    try {
      payload = { ...payload, ...event.data.json() };
    } catch {
      payload.body = event.data.text() || payload.body;
    }
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: "/venta-local/icons/pos-icon-192.png",
      badge: "/venta-local/icons/pos-icon-192.png",
      tag: payload.tag || "pos-sale",
      renotify: true,
      vibrate: [180, 80, 180],
      data: { url: payload.url || "/venta-local/" },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = event.notification.data?.url || "/venta-local/";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if (client.url.includes("/venta-local") && "focus" in client) {
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});
