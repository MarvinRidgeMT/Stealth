/* MotorPrint service worker (hand-written, no build step).
 * - App pages (navigations): NETWORK-ONLY, never written to Cache Storage. Offline, a fixed page precached at install
 *   (same path if it is one of SHELL_URLS, otherwise the "/" shell) is served. Patient ids act as access keys, so
 *   no URL under /patients/ (dashboard, report) is ever stored on the device.
 * - Next.js static assets and the MediaPipe wasm + hand model: cache first after first load.
 * - API: only /api/validation (public, no personal data) is cached, network first.
 *   Patient data (/api/patients/*: sessions, summary, report, doses) is NETWORK-ONLY and never stored in Cache Storage,
 *   so nothing about a person stays on a shared device after the record is deleted.
 * POSTs are never cached here; the page queues them in IndexedDB and resends on reconnect.
 * Nothing cached here is video or audio: the camera and microphone never leave the page.
 */
const VERSION = "mp-v6"; // bump: activate deletes older caches, so the redesigned pages and icons replace the old ones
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

// Navigations: network-only. Never cache.put. Offline fallback = a precached id-free shell page.
async function navigateNetworkOnly(req, url) {
  try {
    return await fetch(req);
  } catch (err) {
    const shell = await caches.open(SHELL);
    const own = !isPrivatePath(url.pathname) && SHELL_URLS.includes(url.pathname) ? await shell.match(url.pathname) : null;
    const hit = own || (await shell.match("/"));
    if (hit) return hit;
    throw err;
  }
}

const isPrivatePath = (pathname) => pathname.startsWith("/patients/") || pathname === "/patients";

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
    // /patients/<id>/... (pages, RSC payloads, anything): never cached; navigations fall back to the "/" shell offline.
    if (isPrivatePath(url.pathname)) {
      if (req.mode === "navigate") event.respondWith(navigateNetworkOnly(req, url));
      return;
    }
    // The /patients/[id] route's JS chunks hold no id, but they are not needed offline (those pages fall back to
    // the "/" shell), so Cache Storage never holds any URL containing /patients/.
    if (url.pathname.includes("/patients/")) return;
    // Same-origin API (proxied by Next to the backend): only the public validation summary is cached.
    if (url.pathname === "/api/validation") {
      event.respondWith(networkFirst(req, DATA));
      return;
    }
    if (url.pathname.startsWith("/api/")) return;
    if (url.pathname.startsWith("/_next/static/") || /\.(png|svg|woff2?|js|css|mp3)$/.test(url.pathname)) {
      event.respondWith(cacheFirst(req, ASSETS));
      return;
    }
    if (req.mode === "navigate") {
      event.respondWith(navigateNetworkOnly(req, url));
      return;
    }
    return;
  }
  // MotorPrint API (another origin in development).
  // NEVER_CACHE: patient records are network-only, no-store. Not passed to respondWith, so the browser fetches them
  // normally and nothing is written to Cache Storage.
  if (url.pathname.startsWith("/api/patients")) return;
  if (url.pathname === "/api/validation") {
    event.respondWith(networkFirst(req, DATA));
  }
});
