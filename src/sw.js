// The build fills in the two placeholders. See vite/service-worker.ts.
const FILES = __FILES__;
const CACHE = "krikbuzz-__VERSION__";

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(FILES))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k.startsWith("krikbuzz-") && k !== CACHE).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  // Live data never comes from this cache. The page keeps its own dated copy of the scorecard.
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
  if (e.request.mode === "navigate") {
    e.respondWith(fetch(e.request).catch(() => caches.match("/", { ignoreVary: true })));
    return;
  }
  // File names carry a hash, so a name match is always the right file, whatever Vary says.
  e.respondWith(caches.match(e.request, { ignoreVary: true }).then((hit) => hit ?? fetch(e.request)));
});

self.addEventListener("push", (e) => {
  const d = e.data?.json() ?? { title: "Wicket!", body: "Open the match to see who's out." };
  e.waitUntil(
    self.registration.showNotification(d.title, {
      body: d.body,
      tag: d.tag,
      renotify: true,
      icon: "/icon-192.png",
      badge: "/badge.png",
      data: { url: d.url ?? "/match/demo" },
    }),
  );
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const target = new URL(e.notification.data.url, location.origin).href;
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((open) => {
      const tab = open.find((c) => c.url.startsWith(target));
      return tab ? tab.focus() : self.clients.openWindow(target);
    }),
  );
});
