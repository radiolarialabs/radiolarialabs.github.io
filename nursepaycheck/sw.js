const CACHE = "nursepaycheck-v15";
const CACHE_PREFIX = "nursepaycheck-";

function appBase() {
  const scope = self.registration && self.registration.scope;
  if (scope) return new URL(scope).pathname;
  return new URL("./", self.location.href).pathname;
}

function scoped(path) {
  const base = appBase();
  if (!path || path === "/") return base;
  return `${base}${String(path).replace(/^\//, "")}`;
}

const SHELL = [
  scoped(""),
  scoped("index.html"),
  scoped("manifest.webmanifest"),
  scoped("favicon.svg"),
  scoped("og-image.png"),
  scoped("icons/icon-192.png"),
  scoped("icons/icon-512.png"),
  scoped("icons/icon.svg"),
];

function sameOrigin(url) {
  return url.origin === self.location.origin;
}

async function precacheAppShell() {
  const cache = await caches.open(CACHE);
  await cache.addAll(SHELL);

  const indexPath = scoped("index.html");
  const rootPath = scoped("");
  const indexResponse = await fetch(indexPath, { cache: "reload" });
  const html = await indexResponse.clone().text();
  await cache.put(indexPath, indexResponse);
  await cache.put(rootPath, await fetch(rootPath, { cache: "reload" }));

  const discovered = new Set();
  for (const match of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    const href = match[1];
    if (href.startsWith("/") && !href.startsWith("//")) discovered.add(href);
  }

  await Promise.all(
    [...discovered].map(async (url) => {
      const response = await fetch(url, { cache: "reload" });
      if (response.ok) await cache.put(url, response);
    }),
  );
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
            .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;

  const url = new URL(event.request.url);
  if (!sameOrigin(url)) return;

  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      try {
        const fresh = await fetch(event.request);
        if (fresh.ok) cache.put(event.request, fresh.clone());
        return fresh;
      } catch {
        const cached =
          (await cache.match(event.request, { ignoreVary: true, ignoreSearch: true })) ||
          (await cache.match(url.pathname, { ignoreVary: true, ignoreSearch: true }));
        if (cached) return cached;
        if (event.request.mode === "navigate") {
          return (
            (await cache.match(scoped("index.html"), { ignoreVary: true })) ||
            (await cache.match(scoped(""), { ignoreVary: true })) ||
            Response.error()
          );
        }
        return Response.error();
      }
    }),
  );
});
