import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMidi, NotMidiError } from '../midi.js';
import { midiFile, END } from './helpers.js';

test('running status, tempo changes on another track, and multi-byte delays', () => {
  const tempo = [0, 0xff, 0x51, 3, 0x0f, 0x42, 0x40, 0x83, 0x60, 0xff, 0x51, 3, 0x07, 0xa1, 0x20, ...END]; // 1 s/beat, then .5
  const notes = [0, 0x90, 60, 100, 0x83, 0x60, 60, 0, 0x83, 0x60, 62, 90, 0x60, 62, 0, ...END];
  const { messages, duration } = parseMidi(midiFile([tempo, notes]));
  assert.deepEqual(messages.map((m) => [Math.round(m.time), ...m.data]), [
    [0, 0x90, 60, 100], [1000, 0x90, 60, 0], [1500, 0x90, 62, 90], [1600, 0x90, 62, 0],
  ]);
  assert.equal(Math.round(duration), 1600);
});

test('program changes, controllers and split SysEx pass through unchanged', () => {
  const t = [0, 0xc2, 5, 0, 0xb2, 7, 99, 0, 0xf0, 2, 1, 2, 0, 0xf7, 2, 3, 0xf7, 0, 0x92, 60, 1, 10, 0x82, 60, 64, ...END];
  assert.deepEqual(parseMidi(midiFile([t])).messages.map((m) => m.data), [
    [0xc2, 5], [0xb2, 7, 99], [0xf0, 1, 2, 3, 0xf7], [0x92, 60, 1], [0x82, 60, 64],
  ]);
});

test('other files are refused; damaged ones keep what is readable', () => {
  assert.throws(() => parseMidi(new Uint8Array(50)), NotMidiError);
  assert.throws(() => parseMidi(new Uint8Array(0)), NotMidiError);
  assert.throws(() => parseMidi(midiFile([END])), NotMidiError);
  const cut = midiFile([[0, 0x90, 60, 1, 10, 0x80, 60, 0, 10, 0x90, 62, 1, ...END]]).slice(0, -6);
  assert.equal(parseMidi(cut).messages.length, 2);
});
