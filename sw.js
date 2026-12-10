// RAZ — caches the app shell so it opens fast; data always comes live from Supabase.
const V = 'raz-web-v12';
const SHELL = ['./', 'index.html', 'raz.css', 'config.js', 'icon.svg', 'vendor/supabase.js', 'vendor/jsbarcode.min.js', 'vendor/zxing.min.js',
  'js/icons.js', 'js/core.js', 'js/views/sell.js', 'js/views/catalog.js', 'js/views/docs.js', 'js/views/money.js', 'js/views/admin.js'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  // network first, cache as fallback: updates show up immediately
  e.respondWith(fetch(e.request, { cache: "no-cache" }).then(r => { const c = r.clone(); caches.open(V).then(x => x.put(e.request, c)); return r; }).catch(() => caches.match(e.request)));
});
