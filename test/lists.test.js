import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import * as lists from '../lists.js';

beforeEach(() => {
  const kept = new Map();
  globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
});

test('the latest song played comes first, once', () => {
  for (const name of ['a', 'b', 'c', 'a']) lists.played(name);
  assert.deepEqual(lists.recentNames(), ['a', 'c', 'b']);
  for (let i = 0; i < 80; i++) lists.played(`song ${i}`);
  assert.equal(lists.recentNames().length, 50);
  assert.equal(lists.recentNames()[0], 'song 79');
});

test('songs go in a playlist once, in order, and can be moved and taken off', () => {
  const { id } = lists.createPlaylist('Favorites');
  for (const name of ['a', 'b', 'c', 'b']) lists.putInPlaylist(id, name, true);
  assert.deepEqual(lists.playlist(id).songs, ['a', 'b', 'c']);
  lists.swapInPlaylist(id, 'a', 'c');
  lists.putInPlaylist(id, 'b', false);
  assert.deepEqual(lists.playlist(id).songs, ['c', 'a']);
});

test('a deleted playlist can be put back where it was', () => {
  const [one, two, three] = ['1', '2', '3'].map(lists.createPlaylist);
  lists.renamePlaylist(two.id, 'Two');
  const undo = lists.deletePlaylist(two.id);
  assert.deepEqual(lists.playlists().map((p) => p.id), [one.id, three.id]);
  undo();
  assert.deepEqual(lists.playlists().map((p) => p.title), ['1', 'Two', '3']);
});
