// Minimal PWA shell cache. Never caches /api/* (state and commands always go to the server) and never touches other sites (GitHub).
// Paths are relative so that the same files work at the PC's address and under a sub-folder of a static host.
const SHELL = "mrworks-shell-v9";
const FILES = ["./", "./app.js", "./pixel.js", "./office.js", "./talk.js", "./grow.js", "./fx.js", "./live.js", "./phone.js", "./config.js", "./style.css", "./icon.svg", "./manifest.webmanifest"];
self.addEventListener("install", (e) => e.waitUntil(caches.open(SHELL).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: "reload" })))).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== SHELL).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin || url.pathname.includes("/api/")) return;
  // always asks the host again (the hosting lets browsers keep files for 10 minutes, which would mix an old and a new screen)
  e.respondWith(fetch(e.request, { cache: "no-cache" }).catch(() => caches.match(e.request)));
});
