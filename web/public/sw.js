const shell = "workout-shell-v1",
  media = "workout-media-v1";
self.addEventListener("install", (event) =>
  event.waitUntil(
    (async () => {
      // A new version takes over right away instead of waiting for every tab to close.
      self.skipWaiting();
      const cache = await caches.open(shell);
      const response = await fetch("/", { cache: "reload" });
      if (!response.ok || response.redirected) throw Error("Shell unavailable");
      const html = await response.clone().text();
      const assets = Array.from(
        html.matchAll(/(?:href|src)="(\/assets\/[^"]+)"/g),
        (m) => m[1],
      );
      await cache.addAll([
        ...assets,
        "/manifest.webmanifest",
        "/192.png",
        "/512.png",
      ]);
      await cache.put("/", response);
    })(),
  ),
);
// Sign-out: forget cached photos, so the next person on this browser can't see them.
self.addEventListener("message", (event) => {
  if (event.data?.type === "signed-out") event.waitUntil(caches.delete(media));
});
self.addEventListener("activate", (event) =>
  event.waitUntil(self.clients.claim()),
);
self.addEventListener("fetch", (event) => {
  const req = event.request,
    url = new URL(req.url);
  if (
    req.method !== "GET" ||
    url.origin !== location.origin ||
    url.pathname.startsWith("/api")
  )
    return;
  const image = url.pathname.startsWith("/media/");
  if (
    !image &&
    req.mode !== "navigate" &&
    !/^\/(assets\/|manifest|192.png|512.png)/.test(url.pathname)
  )
    return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(image ? media : shell);
      const key = req.mode === "navigate" ? "/" : req;
      const hit = await cache.match(key);
      if (hit && req.mode !== "navigate") return hit;
      try {
        const res = await fetch(req);
        if (res.ok && !res.redirected) {
          if (req.mode === "navigate") {
            const html = await res.clone().text();
            await cache.addAll(
              Array.from(
                html.matchAll(/(?:href|src)="(\/assets\/[^"]+)"/g),
                (m) => m[1],
              ),
            );
          }
          await cache.put(key, res.clone());
        }
        return res;
      } catch (e) {
        if (hit) return hit;
        throw e;
      }
    })(),
  );
});
