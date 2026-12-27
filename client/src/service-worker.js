// Built assets and version are substituted at build time, never user data.
const SHELL_CACHE = "__SHELL_CACHE__";
const SHELL_PATHS = __SHELL_PATHS__;
const pathSet = new Set(SHELL_PATHS);
self.addEventListener("install", event => {
  event.waitUntil(caches.open(SHELL_CACHE).then(cache => cache.addAll(SHELL_PATHS)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys
    .filter(key => key.startsWith("cb-shell-") && key !== SHELL_CACHE)
    .map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin ||
      request.headers.has("Authorization") || url.pathname.startsWith("/api") ||
      url.pathname.startsWith("/ws")) return;
  if (request.mode === "navigate" && ["/", "/signin", "/signup", "/login"].includes(url.pathname)) {
    event.respondWith(fetch(request).catch(() => caches.open(SHELL_CACHE).then(cache => cache.match("/"))));
  } else if (pathSet.has(url.pathname)) {
    event.respondWith(caches.open(SHELL_CACHE).then(async cache => (await cache.match(url.pathname)) || fetch(request)));
  }
});
// Future push/notificationclick handlers can be added here without changing
// the strictly public shell cache policy.
// Encrypted, explicitly opted-in wicket notifications. Never cache notification data.
self.addEventListener("push", event => {
  let data; try { data=event.data?.json() } catch { return }
  if(data?.type!=="wicket" || data.matchId!=="demo" || !Number.isSafeInteger(data.sequence) || typeof data.title!=="string" || typeof data.body!=="string")return;
  event.waitUntil(self.registration.showNotification(data.title.slice(0,100),{
    body:data.body.slice(0,220),tag:"wicket-demo-"+data.sequence,icon:"/icons/icon-192.png",badge:"/icons/icon-192.png",data:{url:"/"}
  }));
});
self.addEventListener("notificationclick", event => {
  event.notification.close();
  event.waitUntil(self.clients.matchAll({type:"window",includeUncontrolled:true}).then(async windows=>{
    for(const client of windows){const url=new URL(client.url);if(url.origin===self.location.origin&&url.pathname==="/")return client.focus()}
    return self.clients.openWindow("/");
  }));
});
