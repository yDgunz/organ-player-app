import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMidi, writeMidi } from '../midi.js';
import { Recorder } from '../recorder.js';

test('a recording starts at the first note and keeps its timing', () => {
  let now = 5000;
  const r = new Recorder(() => now);
  r.hear([0x90, 60, 100]); // not recording yet
  r.start();
  now = 9000; r.hear([0x92, 60, 100]);
  now = 9750.4; r.hear([0x82, 60, 0]);
  now = 40000; r.hear([0x92, 64, 100]);
  now = 40200; r.hear([0x82, 64, 0]);
  const { messages } = parseMidi(r.finish());
  assert.deepEqual(messages.map((m) => [Math.round(m.time), ...m.data]),
    [[0, 0x92, 60, 100], [750, 0x82, 60, 0], [31000, 0x92, 64, 100], [31200, 0x82, 64, 0]]);
  assert.equal(r.on, false);
});

test('nothing played gives no recording', () => {
  const r = new Recorder();
  r.start();
  assert.equal(r.finish(), null);
  assert.equal(r.finish(), null);
});

test('a written file reads back the same after long silences', () => {
  const messages = [0, 147, 295, 16700, 3000000].flatMap((t) =>
    [{ time: t, data: [0x90, 50, 90] }, { time: t + 20, data: [0x80, 50, 0] }]);
  const back = parseMidi(writeMidi(messages).buffer).messages;
  assert.deepEqual(back.map((m) => Math.round(m.time)), messages.map((m) => m.time));
});
