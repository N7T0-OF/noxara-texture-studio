/*
 * Service worker. vite.config.ts remplace les trois constantes à la construction.
 * Chaque version a son propre cache, rempli en entier avant d'être utilisée : une page et ses scripts
 * viennent donc toujours de la même version. Seuls les fichiers de l'application y entrent ;
 * les archives de Minecraft viennent d'un autre site et vivent dans IndexedDB, comme les projets.
 */
const VERSION = '__VERSION__', BUILD = '__BUILD__', FILES = __FILES__;
const PREFIX = 'nxts-', CACHE = `${PREFIX}app-${BUILD}`, url = (f) => new URL(f, registration.scope).href;

self.addEventListener('install', (e) => e.waitUntil((async () => {
  const c = await caches.open(CACHE);
  await Promise.all(FILES.map(async (f) => {
    // Un nom dans assets/ contient l'empreinte du fichier : on le reprend de la version précédente s'il y est.
    const old = f.startsWith('assets/') ? await caches.match(url(f)) : null, r = old ?? (await fetch(`${url(f)}?v=${BUILD}`, { cache: 'reload' }));
    if (!r.ok) throw new Error(`${f} : ${r.status}`);
    // Juste après une publication, l'hébergeur peut encore servir l'ancienne page : on refuse, le navigateur réessaiera.
    if (f === './') for (const [, k] of (await r.clone().text()).matchAll(/"\.\/(assets\/[^"]+)"/g)) if (!FILES.includes(k)) throw new Error(`Page d'une autre version : ${k}`);
    await c.put(url(f), r);
  }));
})()));
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  // D'autres sites peuvent partager cette adresse : on ne touche qu'à nos caches.
  for (const k of await caches.keys()) if (k.startsWith(PREFIX) && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('message', (e) => {
  if (e.data === 'activer') void self.skipWaiting();
  else if (e.data === 'version') e.ports[0]?.postMessage({ version: VERSION, files: FILES.map(url) });
});

const OFFLINE = `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Noxara Texture Studio</title><style>body{margin:0;min-height:100vh;display:grid;place-content:center;justify-items:center;gap:14px;padding:24px;text-align:center;background:#16181d;color:#f3f4f6;font:16px/1.5 system-ui,sans-serif}h1{font-size:24px;margin:0}p{margin:0;max-width:34em;color:#a3a6ad}button{font:600 15px system-ui;padding:12px 22px;border:0;border-radius:99px;background:#38bdf8;color:#04202e}</style><h1>Vous êtes hors connexion</h1><p>L’application n’est plus en mémoire sur cet appareil. Vos projets, eux, n’ont pas été effacés : ils réapparaîtront dès que la connexion reviendra.</p><button onclick="location.reload()">Réessayer</button></html>`;
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url), root = new URL(registration.scope);
  if (e.request.method !== 'GET' || u.origin !== root.origin || !u.pathname.startsWith(root.pathname)) return;
  const f = u.pathname.slice(root.pathname.length), page = e.request.mode === 'navigate' && (f === '' || f === 'index.html');
  if (!page && !FILES.includes(f)) return;
  e.respondWith((async () => {
    const hit = await (await caches.open(CACHE)).match(url(page ? './' : f));
    if (hit) return hit;
    try { return await fetch(e.request); } catch (x) { if (page) return new Response(OFFLINE, { headers: { 'content-type': 'text/html; charset=utf-8' } }); throw x; }
  })());
});
