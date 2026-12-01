// =====================================================================
//  Service worker: guarda en el navegador los archivos de la página
//  (HTML, CSS, JS e imágenes de este sitio, y las librerías de jsdelivr y
//  de Clerk) para que la página abra aunque falle internet o el hosting.
//  Siempre intenta primero la red (así cada despliegue se ve enseguida) y
//  usa lo guardado solo si la red falla. Los pedidos a la base (Supabase)
//  no pasan por acá: de eso se ocupa js/respaldo.js.
// =====================================================================
const CACHE = "rotulos-pagina-v1";

// Lo que la página pide solo a veces (el logo del rótulo de Travel Blue) se guarda de entrada
self.addEventListener("install", e => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(["img/travelblue-logo.png"])).catch(() => {}));
});
self.addEventListener("activate", e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

function guardable(url) {
  if (url.origin === self.location.origin) return true;
  if (url.hostname === "cdn.jsdelivr.net") return true;
  // Scripts de Clerk (cuenta Cindy): se sirven desde su "Frontend API" bajo /npm/
  return /clerk/i.test(url.hostname) && url.pathname.startsWith("/npm/");
}

async function guardar(cache, req, resp) {
  const url = new URL(req.url);
  // Un solo ejemplar por archivo: se borran las versiones viejas (?v=...)
  if (url.origin === self.location.origin && url.search) {
    for (const k of await cache.keys(req, { ignoreSearch: true })) if (k.url !== req.url) await cache.delete(k);
  }
  await cache.put(req, resp);
}

async function redPrimero(req) {
  const cache = await caches.open(CACHE);
  try {
    const resp = await fetch(req);
    if (resp.ok && resp.type !== "opaque") { await guardar(cache, req, resp.clone()); return resp; }
    if (resp.status < 500) return resp;
    throw new Error("servidor caído " + resp.status);
  } catch (err) {
    const guardada = (await cache.match(req)) || (await cache.match(req, { ignoreSearch: true })) ||
      (req.mode === "navigate" ? await cache.match(new URL("./", self.location).href, { ignoreSearch: true }) : null);
    if (guardada) return guardada;
    throw err;
  }
}

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (!/^https?:$/.test(url.protocol) || !guardable(url)) return;
  e.respondWith(redPrimero(req));
});
