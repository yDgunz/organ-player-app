import test from 'node:test';
import assert from 'node:assert/strict';
import { writeMidi } from '../midi.js';
import { makeBackup, readBackup, restoreLists } from '../backup.js';

const storage = (values = {}) => {
  const map = new Map(Object.entries(values).map(([k, v]) => [k, JSON.stringify(v)]));
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), get: (k) => JSON.parse(map.get(k)) };
};
const data = writeMidi([{ time: 0, data: [0x90, 60, 100] }, { time: 900, data: [0x80, 60, 0] }]).buffer;
const song = { name: 'a.mid', title: 'Tune “é”', by: 'Me', speed: 1.1, fit: true, adjust: false, group: 'My songs', data, duration: 900 };
const list = (id, songs) => ({ id, title: id, songs });

test('a backup brings everything back on a new computer', () => {
  const old = storage({
    playlists: [list('p', ['a.mid', 'starter:x.mid'])], 'recent-songs': ['a.mid'],
    'organ-setup': { channel: 3, low: 41 }, 'pipe-notes': { 4: 'silent' }, 'tuning-report': { at: 1, cents: [0, null] },
  });
  const backup = readBackup(makeBackup([song], old));
  const [back] = backup.songs;
  assert.deepEqual(new Uint8Array(back.data), new Uint8Array(data));
  assert.deepEqual({ title: back.title, by: back.by, group: back.group, adjust: back.adjust, speed: back.speed, fit: back.fit, duration: Math.round(back.duration) },
    { title: song.title, by: 'Me', group: 'My songs', adjust: false, speed: 1.1, fit: true, duration: 900 });
  const fresh = storage();
  assert.equal(restoreLists(backup, fresh), 1);
  for (const key of ['playlists', 'recent-songs', 'organ-setup', 'pipe-notes', 'tuning-report']) assert.deepEqual(fresh.get(key), old.get(key));
  assert.equal(fresh.getItem('starter-songs'), null);
});

test('restoring changes nothing that is already there', () => {
  const backup = readBackup(makeBackup([], storage({
    playlists: [list('p', ['old']), list('q', [])], 'recent-songs': ['b', 'a'], 'organ-setup': { channel: 3 },
  })));
  const here = storage({ playlists: [list('p', ['new'])], 'recent-songs': ['a'], 'organ-setup': { channel: 0 } });
  assert.equal(restoreLists(backup, here), 1);
  assert.deepEqual(here.get('playlists'), [list('p', ['new']), list('q', [])]);
  assert.deepEqual(here.get('recent-songs'), ['a', 'b']);
  assert.deepEqual(here.get('organ-setup'), { channel: 0 });
});

test('other files are refused and damaged parts left out', () => {
  for (const text of ['', 'hello', 'null', '[]', '{"kind":"other"}']) assert.equal(readBackup(text), null);
  const damaged = readBackup(JSON.stringify({
    kind: 'organ-player-backup', songs: [null, { name: 'x', title: 'x', data: 'AAAA' }, { name: 'x' }],
    playlists: [{ id: 1 }, 'x', list('ok', ['a'])], recent: [1], settings: { 'organ-setup': 'x', other: {} },
  }));
  assert.deepEqual(damaged, { songs: [], playlists: [list('ok', ['a'])], recent: [], settings: {} });
});
