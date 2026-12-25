import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chordNotes } from '../keyboard.js';

test('a chord is built up from its key', () => {
  assert.deepEqual(chordNotes(60, [0, 4, 7, 10], 36, 49), [60, 64, 67, 70]);
});

test('every chord stays on the pipes with all its notes', () => {
  for (const steps of [[0], [0, 4, 7], [0, 3, 7], [0, 4, 7, 10]]) {
    for (let root = 36; root < 85; root++) {
      const notes = chordNotes(root, steps, 36, 49);
      assert.equal(notes.length, steps.length);
      assert.ok(notes.every((n) => n >= 36 && n <= 84));
      assert.deepEqual(new Set(notes.map((n) => n % 12)), new Set(steps.map((s) => (root + s) % 12)));
    }
  }
});
