/* MotorPrint service worker (hand-written, no build step).
 * - App pages: network first, cached copy when offline.
 * - Next.js static assets and the MediaPipe wasm + hand model: cache first after first load.
 * - Read-only API GETs: network first, last good answer when offline.
 * POSTs are never cached here; the page queues them in IndexedDB and resends on reconnect.
 * Nothing cached here is video or audio: the camera and microphone never leave the page.
 */
const VERSION = "mp-v1";
const SHELL = `${VERSION}-shell`;
const ASSETS = `${VERSION}-assets`;
const DATA = `${VERSION}-data`;
const SHELL_URLS = ["/", "/test", "/exam", "/validation", "/demo", "/manifest.webmanifest", "/icon-192.png", "/pcm-capture-worklet.js"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL)
      .then((c) => Promise.allSettled(SHELL_URLS.map((u) => c.add(new Request(u, { cache: "reload" })))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => !k.startsWith(VERSION)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

const isMediapipe = (url) =>
  (url.hostname === "cdn.jsdelivr.net" && url.pathname.includes("@mediapipe/tasks-vision")) ||
  (url.hostname === "storage.googleapis.com" && url.pathname.includes("mediapipe-models"));

async function cacheFirst(req, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) cache.put(req, res.clone());
  return res;
}

async function networkFirst(req, cacheName, fallbackUrl) {
  const cache = await caches.open(cacheName);
  try {
    const res = await fetch(req);
    if (res.ok) cache.put(req, res.clone());
    return res;
  } catch (err) {
    const hit = (await cache.match(req, { ignoreSearch: true })) || (fallbackUrl && (await caches.match(fallbackUrl)));
    if (hit) return hit;
    throw err;
  }
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  if (isMediapipe(url)) {
    event.respondWith(cacheFirst(req, ASSETS));
    return;
  }
  if (url.origin === self.location.origin) {
    if (url.pathname.startsWith("/_next/static/") || /\.(png|svg|woff2?|js|css)$/.test(url.pathname)) {
      event.respondWith(cacheFirst(req, ASSETS));
      return;
    }
    if (req.mode === "navigate") {
      event.respondWith(networkFirst(req, SHELL, "/"));
      return;
    }
    return;
  }
  // MotorPrint API (another origin in development): read-only data, last good answer offline.
  if (url.pathname.startsWith("/api/") && !url.pathname.endsWith(".pdf")) {
    event.respondWith(networkFirst(req, DATA));
  }
});
