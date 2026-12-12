const SHELL_CACHE = "praevail-shell-v3";
const ROUTE_CACHE = "praevail-routes-v3";
const MEDIA_CACHE = "praevail-media-v1";
const VALID_CACHES = new Set([SHELL_CACHE, ROUTE_CACHE, MEDIA_CACHE]);

const PRECACHE_URLS = [
  "/offline",
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon.svg",
  "/icons/apple-touch-icon.png",
];

const OFFLINE_CAPABLE_STUDENT_ROUTES = [
  "/dashboard",
  "/subjects",
  "/practice",
  "/history",
  "/profile",
  "/analytics",
  "/rankings",
];

const STRICT_NETWORK_ONLY_PREFIXES = [
  "/admin",
  "/login",
  "/register",
  "/arena/battles/",
];

function isStrictNetworkOnlyNavigation(pathname) {
  if (STRICT_NETWORK_ONLY_PREFIXES.some((prefix) => pathname.startsWith(prefix))) {
    return true;
  }
  if (pathname.startsWith("/topics/") && pathname.endsWith("/assess")) {
    return true;
  }
  return false;
}

function isOfflineCapableStudentRoute(pathname) {
  return OFFLINE_CAPABLE_STUDENT_ROUTES.some(
    (route) => pathname === route || pathname.startsWith(`${route}/`)
  );
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => {
        if (!self.registration.active) {
          return self.skipWaiting();
        }
        return undefined;
      })
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => !VALID_CACHES.has(k)).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || typeof data !== "object") return;

  if (data.type === "SKIP_WAITING") {
    self.skipWaiting();
    return;
  }

  if (data.type === "CLEAR_USER_CACHE") {
    event.waitUntil(
      Promise.all([caches.delete(ROUTE_CACHE), caches.delete(MEDIA_CACHE)])
    );
    return;
  }

  if (data.type === "WARM_STUDENT_ROUTES") {
    event.waitUntil(
      caches.open(ROUTE_CACHE).then(async (cache) => {
        await Promise.allSettled(
          OFFLINE_CAPABLE_STUDENT_ROUTES.map(async (route) => {
            const existing = await cache.match(route);
            if (existing) return;
            const res = await fetch(route, { credentials: "same-origin" });
            if (res.ok && !res.redirected) {
              await cache.put(route, res.clone());
            }
          })
        );
      })
    );
  }
});

self.addEventListener("sync", (event) => {
  if (event.tag === "praevail-sync") {
    event.waitUntil(
      self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
        for (const client of clients) {
          client.postMessage({ type: "BACKGROUND_SYNC_TRIGGER" });
        }
      })
    );
  }
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Question images: cache-first in user-scoped media cache (cleared on logout)
  if (url.pathname.startsWith("/api/images/")) {
    event.respondWith(
      caches.open(MEDIA_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        const response = await fetch(request);
        if (response.ok) {
          await cache.put(request, response.clone());
        }
        return response;
      })
    );
    return;
  }

  // NEVER cache API requests, answer submissions, sync metadata, or auth endpoints
  if (url.pathname.startsWith("/api/")) return;

  // Navigation requests
  if (request.mode === "navigate") {
    if (isStrictNetworkOnlyNavigation(url.pathname)) {
      event.respondWith(
        fetch(request).catch(async () => {
          const cached = await caches.match("/offline");
          return cached || Response.error();
        })
      );
      return;
    }

    if (isOfflineCapableStudentRoute(url.pathname)) {
      event.respondWith(
        fetch(request)
          .then(async (response) => {
            const contentType = response.headers.get("content-type") || "";
            if (response.ok && !response.redirected && contentType.includes("text/html")) {
              const cache = await caches.open(ROUTE_CACHE);
              await cache.put(url.pathname, response.clone());
            }
            return response;
          })
          .catch(async () => {
            const routeCache = await caches.open(ROUTE_CACHE);
            const cachedRoute =
              (await routeCache.match(request)) || (await routeCache.match(url.pathname));
            if (cachedRoute) return cachedRoute;
            const offlinePage = await caches.match("/offline");
            return offlinePage || Response.error();
          })
      );
      return;
    }

    event.respondWith(
      fetch(request).catch(async () => {
        const cached = await caches.match("/offline");
        return cached || Response.error();
      })
    );
    return;
  }

  // Brand/PWA icons & static images: stale-while-revalidate
  if (
    url.pathname.startsWith("/icons/") ||
    url.pathname.startsWith("/images/") ||
    url.pathname === "/manifest.webmanifest"
  ) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const networkFetch = fetch(request)
          .then((response) => {
            if (response.ok) {
              const copy = response.clone();
              caches.open(SHELL_CACHE).then((cache) => cache.put(request, copy));
            }
            return response;
          })
          .catch(() => cached);
        return cached || networkFetch;
      })
    );
    return;
  }

  // Content-hashed Next.js static chunks (JS, CSS, KaTeX fonts): cache-first
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((response) => {
            if (response.ok) {
              const copy = response.clone();
              caches.open(SHELL_CACHE).then((cache) => cache.put(request, copy));
            }
            return response;
          })
      )
    );
  }
});
