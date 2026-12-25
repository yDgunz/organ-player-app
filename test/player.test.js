import test from 'node:test';
import assert from 'node:assert/strict';
import { Player } from '../player.js';

function rig(messages) {
  const r = { t: 1000, sent: [], ended: 0, stalled: 0 };
  r.player = new Player({
    now: () => r.t,
    send: (data, time) => r.sent.push({ data, time: Math.max(time, r.t) }),
    onEnd: () => r.ended++,
    onStall: () => r.stalled++,
  });
  r.player.load({ messages, duration: messages.at(-1).time });
  r.run = (ms) => { for (let i = 0; i < ms; i += 25) { r.t += 25; r.player.tick(); } };
  // Deliver everything in time order, as the MIDI driver would; return held notes.
  r.held = () => {
    const on = new Set();
    for (const { data: [s, n, v] } of r.sent.map((x, i) => ({ ...x, i })).sort((a, b) => a.time - b.time || a.i - b.i)) {
      if ((s & 0xf0) === 0x90 && v) on.add(`${s & 15},${n}`);
      else if ((s & 0xf0) === 0x80 || (s & 0xf0) === 0x90) on.delete(`${s & 15},${n}`);
    }
    return [...on];
  };
  return r;
}
const song = () => [
  { time: 0, data: [0xc0, 3] },
  { time: 0, data: [0x90, 36, 100] }, // long pedal note
  ...Array.from({ length: 40 }, (_, i) => [
    { time: i * 100, data: [0x91, 60 + (i % 12), 100] },
    { time: i * 100 + 90, data: [0x81, 60 + (i % 12), 0] },
  ]).flat(),
  { time: 4000, data: [0x80, 36, 0] },
];

test('plays everything in order and on time, then ends', () => {
  const r = rig(song());
  r.player.play();
  r.run(4500);
  assert.deepEqual(r.sent.slice(0, 83).map((s) => s.data), song().map((m) => m.data));
  song().forEach((m, i) => assert.equal(r.sent[i].time, 1050 + m.time));
  assert.equal(r.ended, 1);
  assert.deepEqual(r.held(), []);
});

test('pausing at any moment leaves nothing sounding', () => {
  for (let ms = 0; ms < 3000; ms += 25) {
    const r = rig(song());
    r.player.play();
    r.run(ms);
    r.player.pause();
    assert.deepEqual(r.held(), [], `paused after ${ms}`);
  }
});

test('resuming and seeking press held notes again; seeking restores the program', () => {
  const r = rig(song());
  r.player.play();
  r.run(1000);
  r.player.pause();
  r.sent = [];
  r.player.play();
  assert.ok(r.held().includes('0,36'));
  assert.ok(!r.sent.some((s) => s.data[0] === 0xc0));
  r.sent = [];
  r.player.seek(3000);
  assert.ok(r.held().includes('0,36'));
  assert.ok(r.sent.some((s) => s.data[0] === 0xc0));
});

test('changing speed never reorders messages', () => {
  const r = rig(song());
  r.player.play();
  for (let i = 0; i < 40; i++) { r.run(50); r.player.setSpeed(i % 2 ? 0.5 : 1.5); }
  assert.ok(r.sent.every((s, i) => !i || s.time >= r.sent[i - 1].time));
  r.run(9000);
  assert.equal(r.ended, 1);
  assert.deepEqual(r.held(), []);
});

test('waking from sleep pauses rather than rushing to catch up', () => {
  const r = rig(song());
  r.player.play();
  r.run(500);
  const count = r.sent.length;
  r.t += 60000;
  r.player.tick();
  assert.equal(r.stalled, 1);
  assert.equal(r.player.playing, false);
  assert.ok(r.player.position > 400 && r.player.position < 500);
  assert.ok(r.sent.length < count + 10);
  assert.deepEqual(r.held(), []);
});
