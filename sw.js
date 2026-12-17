// Network first: each visit gets the latest version, and the saved copy opens without connection.
const prefix = 'agenda-shell-';
const version = prefix + 'dev'; // Replaced with the commit when publishing.
const shell = [
  './', './manifest.webmanifest', './icons/conejito-192.png', './icons/apple-touch-icon.png',
  ...['app', 'calendar', 'notes', 'drawing', 'books'].map(name => './css/' + name + '.css'),
  ...['sync', 'core', 'calendar', 'google-calendar', 'drawing', 'notes', 'books-data', 'books', 'home', 'account', 'install', 'start'].map(name => './js/' + name + '.js'),
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(version).then(cache => cache.addAll(shell.map(url => new Request(url, {cache:'reload'})))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(key => key.startsWith(prefix) && key !== version).map(key => caches.delete(key))
  )).then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if(request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;
  event.respondWith((async () => {
    const cache = await caches.open(version);
    try {
      const response = await fetch(request, {cache:'no-cache'}); // Never mixes files of two versions.
      if(response.ok && !new URL(request.url).search) event.waitUntil(cache.put(request, response.clone()));
      return response;
    } catch(error) {
      const saved = await cache.match(request, {ignoreSearch:true}) ?? (request.mode === 'navigate' && await cache.match('./'));
      if(saved) return saved;
      throw error;
    }
  })());
});
