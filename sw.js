// Keeps the app working without internet. Change VERSION whenever any file
// changes, or computers that already have the app won't get the update.
const VERSION = '12';
const CACHE = `organ-player-${VERSION}`;
const FILES = [
  './', 'style.css', 'app.js', 'midi.js', 'player.js', 'organ.js', 'library.js', 'ticker.js',
  'notes.js', 'pipes.js', 'keyboard.js', 'lists.js', 'backup.js', 'recorder.js', 'pitch.js', 'ears.js', 'tuner.js', 'report.js', 'fonts/libre-caslon-text.woff2', 'songs/index.json',
  'textures/walnut.webp', 'textures/walnut-upright.webp',
  'manifest.webmanifest', 'icon-192.png', 'icon-512.png',
];

addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const songs = await (await fetch('songs/index.json', { cache: 'reload' })).json();
    const files = [...FILES, ...songs.map((s) => `songs/${s.file}`)];
    const cache = await caches.open(CACHE);
    await cache.addAll(files.map((f) => new Request(f, { cache: 'reload' })));
  })());
});
// The page asks for this when he presses Update now.
addEventListener('message', (e) => { if (e.data === 'update') skipWaiting(); });
addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) =>
    Promise.all(keys.filter((k) => k.startsWith('organ-player-') && k !== CACHE).map((k) => caches.delete(k)))));
});
addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(caches.open(CACHE)
    .then((c) => c.match(e.request, { ignoreSearch: true }))
    .then((hit) => hit || fetch(e.request)));
});
