const CACHE = "simmerbox-shell-v5";
const BASE = new URL("./", self.location.href).pathname;

function asset(path) {
  return `${BASE}${String(path).replace(/^\//, "")}`;
}

const STATIC_PRECACHE = [
  BASE,
  asset("index.html"),
  asset("manifest.webmanifest"),
  asset("favicon.svg"),
  asset("icons/icon-192.png"),
  asset("icons/icon-512.png"),
  asset("og-image.png"),
];

async function cacheResponse(cache, request, response) {
  if (response && response.ok) {
    await cache.put(request, response.clone());
  }
}

async function fetchAndCache(cache, url) {
  const response = await fetch(url, { cache: "reload" });
  await cacheResponse(cache, url, response);
  return response;
}

function assetUrlsFromHtml(html) {
  return [...html.matchAll(/(?:src|href)="([^"]+)"/g)]
    .map((match) => match[1])
    .filter((url) => url.startsWith("/") || url.startsWith("./") || url.startsWith("assets/"))
    .map((url) => {
      if (url.startsWith("/")) return url;
      return new URL(url, `${self.location.origin}${BASE}`).pathname;
    })
    .filter((url) => !url.includes("/api/"));
}

async function precacheAppShell() {
  const cache = await caches.open(CACHE);
  await Promise.all(STATIC_PRECACHE.map((url) => fetchAndCache(cache, url).catch(() => undefined)));

  const indexResponse = (await cache.match(asset("index.html"))) || (await cache.match(BASE));
  if (!indexResponse) return;

  const html = await indexResponse.clone().text();
  const urls = [...new Set(assetUrlsFromHtml(html))];
  await Promise.all(urls.map((url) => fetchAndCache(cache, url).catch(() => undefined)));
}

self.addEventListener("install", (event) => {
  event.waitUntil(precacheAppShell().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith("simmerbox-") && key !== CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.includes("/api/")) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then(async (response) => {
          const cache = await caches.open(CACHE);
          await cacheResponse(cache, asset("index.html"), response);
          await cacheResponse(cache, BASE, response);
          return response;
        })
        .catch(
          async () =>
            (await caches.match(asset("index.html"), { ignoreVary: true })) ||
            (await caches.match(BASE, { ignoreVary: true })),
        ),
    );
    return;
  }

  event.respondWith(
    caches.match(request, { ignoreVary: true }).then((cached) => {
      const fetched = fetch(request)
        .then(async (response) => {
          const cache = await caches.open(CACHE);
          await cacheResponse(cache, request, response);
          return response;
        })
        .catch(() => cached);
      return cached || fetched;
    }),
  );
});
