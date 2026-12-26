import test from 'node:test';
import assert from 'node:assert/strict';
import { spectrum, measure, identify, hzOf, pitchOf, median } from '../pitch.js';

let seed = 1;
const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;

// What a microphone might hear: overtones of a pipe, hiss, and hum from the mains.
function sound(hz, { rate = 48000, tones = [1, 0.5, 0.3, 0.15, 0.1, 0.05], noise = 0.02, hum = 0, volume = 0.1 } = {}) {
  const phase = tones.map(() => random() * 3);
  return Float32Array.from({ length: 32768 }, (_, i) => {
    let x = noise * volume * random() * 3;
    if (hz) tones.forEach((t, k) => { x += volume * t * Math.sin((2 * Math.PI * hz * (k + 1) * i) / rate + phase[k]); });
    for (const k of [1, 2, 3]) x += (volume * hum * Math.sin((2 * Math.PI * 60 * k * i) / rate)) / k;
    return x;
  });
}

const worst = (options, pipes = 49, step = 1) => {
  let max = 0;
  for (let p = 0; p < pipes; p += step) {
    const off = [0, 3, -14, 41, -77][p % 5];
    const got = measure(spectrum(sound(hzOf(36 + p) * 2 ** (off / 1200), options), options.rate || 48000), hzOf(36 + p), options.room);
    assert.ok(got, `pipe ${p + 1} not heard`);
    max = Math.max(max, Math.abs(got.cents - off));
  }
  return max;
};

test('every pipe is measured to within a cent', () => {
  assert.ok(worst({}) < 0.5, String(worst({})));
  assert.ok(worst({ rate: 44100, noise: 0.15 }, 49, 2) < 1);
});

test('low pipes are measured even when the microphone misses their lowest tone', () => {
  assert.ok(worst({ tones: [0.004, 0.05, 0.3, 0.2, 0.2, 0.1], noise: 0.05 }, 20) < 1);
});

test('stopped pipes, with every other overtone missing, are measured', () => {
  assert.ok(worst({ tones: [1, 0, 0.3, 0, 0.1] }, 49, 2) < 1);
});

test('a pipe an octave above or below its key measures the same', () => {
  for (const octave of [2, 0.5]) {
    const got = measure(spectrum(sound(hzOf(60) * octave * 2 ** (12 / 1200)), 48000), hzOf(60));
    assert.ok(Math.abs(got.cents - 12) < 1, `${octave}: ${got.cents}`);
  }
});

test('a silent pipe is not heard, whatever the room sounds like', () => {
  for (const hum of [0, 0.3]) {
    const room = spectrum(sound(0, { hum, noise: 0.1 }), 48000).size;
    for (let p = 0; p < 49; p++) {
      const got = measure(spectrum(sound(0, { hum, noise: 0.1 }), 48000), hzOf(36 + p), room);
      assert.equal(got, null, `pipe ${p + 1}, hum ${hum}: ${got?.cents}`);
    }
    assert.equal(identify(spectrum(sound(0, { hum, noise: 0.1 }), 48000), 440, room), null);
  }
  assert.equal(measure(spectrum(new Float32Array(32768), 48000), 440), null);
});

test('mains hum does not pull the reading', () => {
  const room = spectrum(sound(0, { hum: 0.1 }), 48000).size;
  assert.ok(worst({ hum: 0.1, room }, 49, 2) < 2);
});

test('the note is recognised without being told', () => {
  for (let n = 36; n < 85; n += 2) {
    const got = identify(spectrum(sound(hzOf(n, 443) * 2 ** (9 / 1200)), 48000), 443);
    assert.equal(got.note % 12, n % 12, `${n} heard as ${got.note}`);
    assert.ok(Math.abs(got.cents - 9) < 1);
  }
});

test('the pitch of the whole organ ignores pipes that are badly out', () => {
  assert.ok(Math.abs(pitchOf([8, 7, 9, 8, -60]) - hzOf(69) * 2 ** (8 / 1200)) < 1e-6);
  assert.equal(median([3, 1, 2, 4]), 2.5);
});
