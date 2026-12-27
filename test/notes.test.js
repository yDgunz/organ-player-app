import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseMidi } from '../midi.js';
import { toNotes, toMessages, fitToOrgan, adjustToOrgan, outOfRange, PIPES } from '../notes.js';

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
    assert.ok(song.messages.every((m) => [0x80, 0x90].includes(m.data[0] & 0xf0)), `${s.title} has only notes`);
    for (const low of [36, 41, 48]) {
      const { messages } = fitToOrgan(song, { channel: 4, low });
      checkKeys(messages, `${s.title} from ${low}`);
      for (const { data: [status, note] } of messages) {
        assert.equal(status & 15, 4);
        assert.ok(note >= low && note < low + PIPES, `${s.title}: ${note} from ${low}`);
      }
    }
  }
});

const n = (part, note, start, end) => ({ part, note, start, end });
const fit = (notes, low = 36) => toNotes(fitToOrgan({ duration: 9000, messages: toMessages(notes) }, { channel: 0, low }).messages, 9000);

test('songs that already fit are left alone', () => {
  const notes = [n(0, 36, 0, 400), n(0, 60, 500, 900), n(0, 84, 1000, 1400)];
  assert.deepEqual(fit(notes), notes);
});

test('a phrase that runs off the top comes down whole', () => {
  const filler = n(0, 36, 0, 9000); // pins the key, so nothing is transposed
  const low = n(1, 84, 0, 9000);
  const phrase = [79, 83, 86, 83].map((note, i) => n(2, note, 4000 + i * 300, 4200 + i * 300));
  const result = fit([filler, low, ...phrase]).filter((x) => x.start >= 4000);
  assert.deepEqual(result.map((x) => x.note), [67, 71, 74, 71]);
});

test('the tune is not cut short by its accompaniment; repeats are struck again', () => {
  assert.deepEqual(fit([n(0, 60, 0, 1000), n(1, 60, 500, 700), n(0, 60, 1000, 2000)]), [
    n(0, 60, 0, 940), n(0, 60, 1000, 2000),
  ]);
});

test('songs go round a silent pipe', () => {
  for (const s of index) {
    const song = parseMidi(fs.readFileSync(new URL(s.file, songs)));
    const silent = [40, 72, 84];
    const { messages } = fitToOrgan(song, { channel: 0, low: 36, silent });
    checkKeys(messages, s.title);
    for (const { data: [, note] } of messages) {
      assert.ok(note >= 36 && note < 36 + PIPES && !silent.includes(note), `${s.title}: ${note}`);
    }
  }
});

test('notes the organ has no pipe for are counted, but not drums', () => {
  const song = { duration: 9000, messages: toMessages([n(0, 35, 0, 100), n(0, 36, 0, 100), n(1, 84, 0, 100), n(1, 85, 0, 100), n(1, 90, 200, 300), n(9, 20, 0, 100)]) };
  assert.deepEqual(outOfRange(song, 36), { total: 5, tooLow: 1, tooHigh: 2 });
  assert.deepEqual(outOfRange(song, 41), { total: 5, tooLow: 2, tooHigh: 1 });
});

test('adjusting moves only notes, and keeps channels, stops and drums', () => {
  const other = [
    { time: 0, data: [0xc2, 19] }, { time: 500, data: [0xb2, 7, 90] }, { time: 500, data: [0xf0, 1, 2, 0xf7] },
    { time: 500, data: [0x99, 20, 80] }, { time: 600, data: [0x89, 20, 0] },
  ];
  const notes = [n(2, 36, 0, 500), n(2, 60, 500, 900), n(5, 84, 500, 900), n(5, 24, 500, 900), n(5, 36, 600, 800)];
  const song = { duration: 1000, messages: [...other, ...toMessages(notes)].sort((a, b) => a.time - b.time) };
  const result = adjustToOrgan(song, { low: 36 });
  checkKeys(result.messages.filter((m) => [0x80, 0x90].includes(m.data[0] & 0xf0)), 'adjusted');
  assert.deepEqual(outOfRange(result, 36), { total: result.messages.filter((m) => (m.data[0] & 0xf0) === 0x90).length - 1, tooLow: 0, tooHigh: 0 });
  for (const m of other) assert.ok(result.messages.includes(m));
  assert.deepEqual(toNotes(result.messages, 1000).filter((x) => x.part === 2), notes.slice(0, 2));
  // The stop change comes after the old key is let go and before the new one.
  const at = result.messages.filter((m) => m.time === 500 && (m.data[0] & 15) === 2).map((m) => m.data[0] & 0xf0);
  assert.deepEqual(at, [0x80, 0xb0, 0x90]);
});
