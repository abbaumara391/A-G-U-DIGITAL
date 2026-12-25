// ==========================================
// A G U DIGITAL
// SERVICE WORKER — RESILIENT OFFLINE FALLBACK
// ==========================================

const CACHE_NAME = "agu-digital-v13-navigation-fallback";

const APP_FILES = [
  "./",
  "./index.html",
  "./styles.css",
  "./config.js",
  "./app.js",
  "./admin.html",
  "./admin.css",
  "./admin.js",
  "./manifest.json"
];

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(APP_FILES))
  );
  self.skipWaiting();
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys().then(cacheNames =>
      Promise.all(
        cacheNames
          .filter(name =>
            (name.startsWith("agu-global-digital-") || name.startsWith("agu-digital-")) &&
            name !== CACHE_NAME
          )
          .map(name => caches.delete(name))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith((async () => {
    try {
      const response = await fetch(request);
      if (response && response.ok && response.type === "basic") {
        const copy = response.clone();
        caches.open(CACHE_NAME).then(cache => cache.put(request, copy)).catch(() => {});
      }
      return response;
    } catch (error) {
      // Ignore query strings when looking for cached app files.
      const cached = await caches.match(request, { ignoreSearch: true });
      if (cached) return cached;

      // A navigation request should fall back to the cached app shell,
      // not a plain-text response that leaves the browser on a blank page.
      if (request.mode === "navigate") {
        const appShell = await caches.match("./index.html") || await caches.match("./");
        if (appShell) return appShell;
      }

      return new Response(
        request.mode === "navigate"
          ? "<!doctype html><html><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><title>A G U DIGITAL</title></head><body><main><h2>Connection unavailable</h2><p>Please reconnect to the internet and reload A G U DIGITAL.</p></main></body></html>"
          : "Connection unavailable. Please reconnect and retry.",
        {
          status: 503,
          headers: { "Content-Type": request.mode === "navigate" ? "text/html; charset=utf-8" : "text/plain; charset=utf-8" }
        }
      );
    }
  })());
});
