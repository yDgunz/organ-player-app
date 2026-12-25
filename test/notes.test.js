import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseMidi } from '../midi.js';
import { toNotes, toMessages, assignChannels } from '../notes.js';

const songs = new URL('../songs/', import.meta.url);
const index = JSON.parse(fs.readFileSync(new URL('index.json', songs)));

// No key pressed while already down, and nothing left held at the end.
function checkKeys(messages, label) {
  const down = new Set();
  for (const { data: [status, note, velocity] } of messages) {
    const key = `${status & 15},${note}`;
    if ((status & 0xf0) === 0x90 && velocity) {
      assert.ok(!down.has(key), `${label}: ${key} pressed twice`);
      down.add(key);
    } else {
      assert.ok(down.delete(key), `${label}: ${key} released twice`);
    }
  }
  assert.equal(down.size, 0, label);
}

test('every starter song is there, listed correctly, and safe for an organ', () => {
  assert.ok(index.length > 60);
  assert.equal(new Set(index.map((s) => s.file)).size, index.length);
  for (const s of index) {
    const song = parseMidi(fs.readFileSync(new URL(s.file, songs)));
    assert.ok(Math.abs(song.duration - s.duration) < 5, s.title);
    for (const { data: [status, note] } of song.messages) {
      assert.ok([0x80, 0x90].includes(status & 0xf0), `${s.title} has only notes`);
      assert.ok((status & 15) < 3 && note >= 36 && note <= ((status & 15) === 2 ? 67 : 96), s.title);
    }
    checkKeys(song.messages, s.title);
    checkKeys(assignChannels(song, [4, 4, 4]).messages, `${s.title} on one keyboard`);
  }
});

test('parts go to the chosen channels; shared notes join, repeats are struck again', () => {
  const n = (part, note, start, end) => ({ part, note, start, end });
  const song = { duration: 1000, messages: toMessages([
    n(0, 60, 0, 1000), n(1, 60, 0, 500), n(2, 40, 0, 500), n(1, 60, 500, 900),
  ]) };
  assert.deepEqual(toNotes(assignChannels(song, [5, 5, 9]).messages, 1000), [
    n(5, 60, 0, 440), n(9, 40, 0, 500), n(5, 60, 500, 1000),
  ]);
});
