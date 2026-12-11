/* PlanTech mobile — service d'arrière-plan : garde une copie de l'appli pour l'ouvrir sans réseau.
 * Enregistré uniquement par mobile.html, avec la portée « mobile » : la version ordinateur n'est pas concernée.
 * Toujours le réseau d'abord (les mises à jour arrivent tout de suite), la copie seulement si le réseau manque.
 * Les données (api/…) ne passent jamais par ici : la copie hors connexion des rendez-vous est gérée par mobile.js. */
const CACHE = 'plantech-mobile-v2';
const SHELL = ['mobile.html', 'css/mobile.css', 'js/core.js', 'js/seed.js', 'js/store.js', 'js/mobile.js', 'manifest.webmanifest', 'assets/icon.svg', 'assets/icon-192.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('plantech-mobile-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.includes('/api/') || url.pathname.endsWith('.apk')) return;
  e.respondWith(
    fetch(req).then(res => {
      if (res && res.ok && res.type === 'basic') { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || (req.mode === 'navigate' ? caches.match('mobile.html') : Response.error())))
  );
});
