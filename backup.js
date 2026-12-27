// A backup is one file with everything the app remembers. Putting it back only
// adds what's missing: nothing already on the computer is changed or removed.

import { parseMidi } from './midi.js';

const KIND = 'organ-player-backup';
const SETTINGS = ['organ-setup', 'starter-songs', 'pipe-notes', 'tuning-report', 'practice-report'];

const toBase64 = (buffer) =>
  btoa(Array.from(new Uint8Array(buffer), (c) => String.fromCharCode(c)).join(''));
const fromBase64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0)).buffer;

const isObject = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const isNames = (x) => Array.isArray(x) && x.every((n) => typeof n === 'string');
const isPlaylist = (p) => isObject(p) && typeof p.id === 'string' && typeof p.title === 'string' && isNames(p.songs);

export function makeBackup(songs, storage) {
  const stored = (key, empty) => JSON.parse(storage.getItem(key) || empty);
  return JSON.stringify({
    kind: KIND,
    songs: songs.map(({ name, title, by, group, speed, fit, adjust, data }) => ({ name, title, by, group, speed, fit, adjust, data: toBase64(data) })),
    playlists: stored('playlists', '[]'),
    recent: stored('recent-songs', '[]'),
    settings: Object.fromEntries(SETTINGS.map((key) => [key, stored(key, 'null')])),
  });
}

// Returns what's in the file, leaving out anything damaged, or null if it isn't a backup.
export function readBackup(text) {
  let file;
  try {
    file = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObject(file) || file.kind !== KIND) return null;
  const list = (x) => (Array.isArray(x) ? x : []);
  const songs = list(file.songs).flatMap((s) => {
    try {
      const data = fromBase64(s.data);
      if (typeof s.name !== 'string' || typeof s.title !== 'string') return [];
      const speed = s.speed >= 0.5 && s.speed <= 1.5 ? s.speed : 1;
      return [{ name: s.name, title: s.title, by: String(s.by || ''), group: String(s.group || ''), speed, fit: !!s.fit, adjust: typeof s.adjust === 'boolean' ? s.adjust : undefined, data, duration: parseMidi(data).duration }];
    } catch {
      return [];
    }
  });
  const settings = isObject(file.settings) ? file.settings : {};
  return {
    songs,
    playlists: list(file.playlists).filter(isPlaylist),
    recent: isNames(file.recent) ? file.recent : [],
    settings: Object.fromEntries(SETTINGS.filter((key) => isObject(settings[key])).map((key) => [key, settings[key]])),
  };
}

// Puts back the lists and settings. The songs are left to the caller.
export function restoreLists(backup, storage) {
  const here = JSON.parse(storage.getItem('playlists') || '[]');
  const missing = backup.playlists.filter((p) => !here.some((h) => h.id === p.id));
  storage.setItem('playlists', JSON.stringify([...here, ...missing]));
  const recent = JSON.parse(storage.getItem('recent-songs') || '[]');
  storage.setItem('recent-songs', JSON.stringify([...new Set([...recent, ...backup.recent])].slice(0, 50)));
  for (const [key, value] of Object.entries(backup.settings)) {
    if (storage.getItem(key) === null) storage.setItem(key, JSON.stringify(value));
  }
  return missing.length;
}
