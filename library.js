// The songs, kept on this computer in IndexedDB.
// Song: { name (file name, unique), title, data (ArrayBuffer), duration, speed }

const wrap = (request) =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

let db;
async function store(mode) {
  if (!db) {
    const open = indexedDB.open('organ-player', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('songs', { keyPath: 'name' });
    db = await wrap(open);
  }
  return db.transaction('songs', mode).objectStore('songs');
}

export const allSongs = async () => wrap((await store('readonly')).getAll());
export const saveSong = async (song) => wrap((await store('readwrite')).put(song));
export const removeSong = async (name) => wrap((await store('readwrite')).delete(name));

export const titleFrom = (fileName) =>
  fileName.replace(/\.[a-z0-9]{2,4}$/i, '').replace(/_+/g, ' ').trim() || fileName;

// ---- Starter songs ----
// These come with the app, so only changes to them are remembered.

const STARTERS_KEY = 'starter-songs';
const changes = () => ({ hidden: [], speeds: {}, ...JSON.parse(localStorage.getItem(STARTERS_KEY) || '{}') });
const remember = (c) => localStorage.setItem(STARTERS_KEY, JSON.stringify(c));

export async function starterSongs() {
  const { hidden, speeds } = changes();
  const list = await (await fetch('songs/index.json')).json();
  return list
    .filter((s) => !hidden.includes(s.file))
    .map((s) => ({ ...s, name: `starter:${s.file}`, starter: true, speed: speeds[s.file] || 1 }));
}

export function setStarterSpeed(song) {
  const c = changes();
  c.speeds[song.file] = song.speed;
  remember(c);
}

export function hideStarter(song, hide) {
  const c = changes();
  c.hidden = c.hidden.filter((f) => f !== song.file);
  if (hide) c.hidden.push(song.file);
  remember(c);
}

export const showAllStarters = () => remember({ ...changes(), hidden: [] });

export async function songData(song) {
  if (!song.starter) return song.data;
  const response = await fetch(`songs/${song.file}`);
  if (!response.ok) throw new Error(`${response.status} for ${song.file}`);
  return response.arrayBuffer();
}
