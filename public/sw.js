/* Service worker MBM Service — membuat aplikasi bisa diinstal & tetap terbuka saat sinyal lemah.
   Data (/api) TIDAK pernah di-cache di sini: selalu langsung ke server. */
const CACHE = 'mbm-shell-v2';
/** Satu build ±40 file. File build lama dibuang agar penyimpanan HP tidak terus bertambah tiap update. */
const MAX_ASSETS = 90;
const SHELL = ['/', '/manifest.webmanifest', '/favicon.svg', '/icons/icon-192.png', '/icons/icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await c.addAll(SHELL);
    // Simpan juga file JS/CSS yang dipakai halaman utama agar aplikasi tetap terbuka tanpa sinyal
    try {
      const html = await (await c.match('/')).text();
      const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
      await c.addAll(assets);
    } catch { /* tidak fatal */ }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

const isHtml = (res) => (res.headers.get('content-type') || '').includes('text/html');

async function storeAsset(req, res) {
  const c = await caches.open(CACHE);
  await c.put(req, res);
  const assets = (await c.keys()).filter((r) => new URL(r.url).pathname.startsWith('/assets/'));
  await Promise.all(assets.slice(0, Math.max(0, assets.length - MAX_ASSETS)).map((r) => c.delete(r)));
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api')) return;
  if (url.pathname.startsWith('/download/')) return; // unduhan aplikasi Android: langsung ke server

  // Halaman: ambil versi terbaru dari server; bila offline pakai salinan terakhir.
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok && isHtml(res)) { const copy = res.clone(); e.waitUntil(caches.open(CACHE).then((c) => c.put('/', copy))); }
          return res;
        })
        .catch(() => caches.match('/').then((r) => r || Response.error())),
    );
    return;
  }

  // File build (/assets/*-hash.js|css) tidak pernah berubah isinya: cache dulu.
  if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/icons/')) {
    e.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        if (res.ok && !isHtml(res)) e.waitUntil(storeAsset(req, res.clone()));
        return res;
      })),
    );
  }
});
