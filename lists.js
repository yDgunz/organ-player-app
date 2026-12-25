// Playlists, and the songs played lately, remembered on this computer. Songs are
// kept by name, so one that's removed and later brought back takes its old place.

const read = (key) => JSON.parse(localStorage.getItem(key) || '[]');
const write = (key, value) => localStorage.setItem(key, JSON.stringify(value));

const RECENT = 'recent-songs';
const MOST_RECENT = 50;

export const recentNames = () => read(RECENT);
export const played = (name) =>
  write(RECENT, [name, ...recentNames().filter((n) => n !== name)].slice(0, MOST_RECENT));

// ---- Playlists: { id, title, songs (their names, in order) } ----

const PLAYLISTS = 'playlists';

export const playlists = () => read(PLAYLISTS);
export const playlist = (id) => playlists().find((p) => p.id === id);

function change(id, edit) {
  const all = playlists();
  const list = all.find((p) => p.id === id);
  if (!list) return;
  edit(list);
  write(PLAYLISTS, all);
}

export function createPlaylist(title) {
  const list = { id: crypto.randomUUID(), title, songs: [] };
  write(PLAYLISTS, [...playlists(), list]);
  return list;
}

export const renamePlaylist = (id, title) => change(id, (p) => { p.title = title; });

// Returns a function that puts it back.
export function deletePlaylist(id) {
  const all = playlists();
  const at = all.findIndex((p) => p.id === id);
  const [gone] = all.splice(at, 1);
  write(PLAYLISTS, all);
  return () => write(PLAYLISTS, playlists().toSpliced(at, 0, gone));
}

export const putInPlaylist = (id, name, wanted) => change(id, (p) => {
  if (wanted === p.songs.includes(name)) return;
  if (wanted) p.songs.push(name);
  else p.songs = p.songs.filter((n) => n !== name);
});

export const swapInPlaylist = (id, a, b) => change(id, (p) => {
  p.songs = p.songs.map((n) => (n === a ? b : n === b ? a : n));
});
