// Change the revision when releasing a new offline bundle. The previous bundle stays in
// service until installation has fetched and checked the complete replacement.
const revision = '20261202-return-v1';
const prefix = 'marsplus:' + self.registration.scope + ':';
const cacheName = prefix + revision;
const url = path => new URL(path, self.registration.scope).href;
const entry = url('index.html');

async function bundle() {
  const cache = await caches.open(cacheName);
  const fetchFile = async path => {
    const response = await fetch(url(path), { cache: 'reload' });
    if (!response.ok) throw new Error(path + ' returned ' + response.status);
    await cache.put(url(path), response.clone());
    return response;
  };
  try {
    const html = await (await fetchFile('index.html')).text();
    const localAssets = [...html.matchAll(/(?:href|src)="((?:styles|src|assets)\/[^"]+)"/g)].map(match => match[1]);
    const sites = ['jezero-issole', 'jezero-rimplas'];
    const dataAssets = [
      'i18n/en.json', 'i18n/es.json', 'data/model-parameters.json', 'data/atlas/regions.json', 'data/dust/catalog.json',
      'data/world/relief.jpg', 'data/world/slope.png', 'data/world/geology.png',
      'src/infrastructure/routing/route-worker.js',
      'assets/globe/globe.json', 'assets/globe/viking-mdim21-full.jpg', 'assets/globe/sky-nasa-svs.jpg',
      'assets/globe/mars-plus-logo-ai.png', 'assets/globe/mola-megdr-8ppd.i16.gz', 'assets/globe/geology-tanaka2014.u8.gz',
      'data/dust/storm-frequency.u8.gz', 'data/dust/cdod-my34.u8.gz', 'data/dust/cdod-climatology.u8.gz',
    ];
    for (const site of sites) {
      const base = 'data/sites/' + site + '/';
      const manifest = await (await fetchFile(base + 'manifest.json')).json();
      if (manifest.site !== site || !Array.isArray(manifest.files)) throw new Error('Invalid site package');
      for (const file of manifest.files) dataAssets.push(base + file.file);
    }
    await cache.addAll([...new Set([...localAssets, ...dataAssets])].map(path => new Request(url(path), { cache: 'reload' })));
  } catch (error) {
    await caches.delete(cacheName);
    throw error;
  }
}

self.addEventListener('install', event => event.waitUntil(bundle()));
self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const name of await caches.keys()) if (name.startsWith(prefix) && name !== cacheName) await caches.delete(name);
  await self.clients.claim();
})()));

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;
  const pathname = new URL(request.url).pathname;
  const start = new URL(self.registration.scope).pathname;
  const key = request.mode === 'navigate' && (pathname === start || pathname === start + 'index.html') ? entry : request;
  event.respondWith(caches.open(cacheName).then(async cache => (await cache.match(key)) ?? fetch(request)));
});
