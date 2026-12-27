/* Service worker do Sacada: guarda a interface para o app abrir na hora e sem internet.
   Os dados (/api) nunca passam pelo cache. O servidor troca a versão abaixo a cada mudança em public/. */
const CACHE = 'sacada-app-__VERSAO__';
const FONTS = 'sacada-fontes';
const SHELL = ['/', '/styles.css', '/app.js', '/manifest.webmanifest', '/logo.png', '/favicon.ico', '/icons/icon-192.png', '/icons/apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k.startsWith('sacada-app-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('message', e => { if (e.data === 'atualizar') self.skipWaiting(); });

async function font(req) {
  const c = await caches.open(FONTS), hit = await c.match(req);
  if (hit) return hit;
  const r = await fetch(req);
  if (r.ok || r.type === 'opaque') c.put(req, r.clone());
  return r;
}

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') return e.respondWith(font(e.request));
  if (url.origin !== location.origin) return;
  const path = url.pathname === '/index.html' ? '/' : url.pathname;
  if (!SHELL.includes(path)) return;
  e.respondWith(caches.open(CACHE).then(c => c.match(path)).then(hit => hit || fetch(e.request)));
});
