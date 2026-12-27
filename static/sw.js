const SHELL_CACHE = "coolflow-shell-v3";
const ASSET_CACHE = "coolflow-assets-v2";

self.addEventListener("push", event => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { body: event.data?.text() || "A new service order is available." }; }
  event.waitUntil(self.registration.showNotification(data.title || "New Coolflow order", {
    body: data.body || "A new service order is available for your team.",
    icon: "/icons/coolflow-192.png",
    badge: "/icons/coolflow-192.png",
    data: { url: data.url || "/dashboard" },
    tag: data.tag || "coolflow-new-order",
    renotify: true,
  }));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "/dashboard", self.location.origin).href;
  event.waitUntil((async () => {
    const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of clients) {
      if ("focus" in client && "navigate" in client) {
        await client.navigate(target);
        return client.focus();
      }
    }
    return self.clients.openWindow(target);
  })());
});

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(SHELL_CACHE)
      .then(cache => cache.addAll(["/", "/manifest.webmanifest", "/icons/coolflow-192.png", "/icons/coolflow-512.png"]))
      .catch(() => undefined)
  );
  self.skipWaiting();
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(keys
      .filter(key => key.startsWith("coolflow-") && key !== SHELL_CACHE && key !== ASSET_CACHE)
      .map(key => caches.delete(key))))
  );
  self.clients.claim();
});

self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;

  if (request.mode === "navigate") {
    event.respondWith(fetch(request).then(response => {
      if (response.ok) {
        const cachedResponse = response.clone();
        event.waitUntil(caches.open(SHELL_CACHE).then(cache => cache.put("/", cachedResponse)).catch(() => undefined));
      }
      return response;
    }).catch(async () => (await caches.match("/")) || Response.error()));
    return;
  }

  if (url.pathname.startsWith("/assets/") || url.pathname.startsWith("/icons/")) {
    event.respondWith(caches.open(ASSET_CACHE).then(async cache => {
      const cached = await cache.match(request);
      if (cached) return cached;
      const response = await fetch(request);
      if (response.ok) {
        const cachedResponse = response.clone();
        event.waitUntil(cache.put(request, cachedResponse).catch(() => undefined));
      }
      return response;
    }));
  }
});
