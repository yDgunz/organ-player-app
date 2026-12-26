// Measures the pitch of a steady organ pipe from a moment of sound.
//
// A pipe's overtones are exact multiples of its pitch, so every one that can be
// heard says what the pitch is. That matters for the low pipes, whose lowest
// tone a small microphone hardly picks up.

const SIZE = 65536; // points in each spectrum
const OVERTONES = 10;
const WIDEST = 120; // cents to either side of the note that are searched

export const hzOf = (note, a4 = 440) => a4 * 2 ** ((note - 69) / 12);
export const centsBetween = (hz, from) => 1200 * Math.log2(hz / from);
export const median = (values) => {
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

let tables;
function fft(re, im) {
  const n = re.length;
  if (!tables) {
    const cos = Float64Array.from({ length: n / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / n));
    const sin = Float64Array.from({ length: n / 2 }, (_, i) => Math.sin((2 * Math.PI * i) / n));
    const bits = Math.log2(n);
    const swap = Uint32Array.from({ length: n }, (_, i) => {
      let r = 0;
      for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
      return r;
    });
    tables = { cos, sin, swap };
  }
  const { cos, sin, swap } = tables;
  for (let i = 0; i < n; i++) {
    const j = swap[i];
    if (j > i) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let half = 1; half < n; half *= 2) {
    const step = n / (2 * half);
    for (let start = 0; start < n; start += 2 * half) {
      for (let k = 0; k < half; k++) {
        const c = cos[k * step];
        const s = sin[k * step];
        const a = start + k;
        const b = a + half;
        const x = re[b] * c + im[b] * s;
        const y = im[b] * c - re[b] * s;
        re[b] = re[a] - x; im[b] = im[a] - y;
        re[a] += x; im[a] += y;
      }
    }
  }
}

// How strongly each frequency sounds. `width` is how far a pure tone spreads.
export function spectrum(samples, rate) {
  const n = Math.min(samples.length, SIZE);
  const re = new Float64Array(SIZE);
  const im = new Float64Array(SIZE);
  const spread = n / 7; // a bell curve, so that the top of a peak is easy to find
  for (let i = 0; i < n; i++) re[i] = samples[i] * Math.exp(-0.5 * ((i - n / 2) / spread) ** 2);
  fft(re, im);
  const size = new Float64Array(SIZE / 2);
  for (let i = 0; i < size.length; i++) size[i] = Math.hypot(re[i], im[i]) / spread;
  return { size, step: rate / SIZE, width: Math.ceil((SIZE / spread) * 0.55) };
}

// The strongest peak within `reach` places of `at`, or null if nothing there
// stands clear of its surroundings and of the room's own noise.
function peakNear({ size, step, width }, hz, reach, room) {
  const at = hz / step;
  const from = Math.max(2, Math.floor(at - reach));
  const to = Math.min(size.length - 2, Math.ceil(at + reach));
  let top = -1;
  for (let i = from; i <= to; i++) {
    if (size[i] >= size[i - 1] && size[i] > size[i + 1] && (top < 0 || size[i] > size[top])) top = i;
  }
  if (top < 0) return null;
  const around = [];
  for (let i = width; i < width * 4; i += 2) {
    if (top - i > 0) around.push(size[top - i]);
    if (top + i < size.length) around.push(size[top + i]);
  }
  let noise = median(around) + 1e-9;
  if (room) for (let i = top - 2; i <= top + 2; i++) noise = Math.max(noise, room[i] || 0);
  if (size[top] < noise * 5) return null;
  const [a, b, c] = [size[top - 1], size[top], size[top + 1]].map((x) => Math.log(x + 1e-12));
  return { hz: (top + (0.5 * (a - c)) / (a - 2 * b + c)) * step, size: size[top], clear: size[top] / noise };
}

// How well a pitch explains the sound: the strength found at its overtones.
function fits({ size, step }, hz) {
  let sum = 0;
  for (let k = 1; k <= OVERTONES; k++) {
    const i = Math.round((hz * k) / step);
    if (i >= size.length) break;
    sum += Math.sqrt(size[i]) * 0.85 ** k;
  }
  return sum;
}

// Given a rough pitch, works it out finely from every overtone that's clear.
function refine(spec, rough, room) {
  let total = 0;
  let sum = 0;
  let best = 0;
  let loudest = 0;
  for (let k = 1; k <= OVERTONES; k++) {
    const peak = peakNear(spec, rough * k, Math.max(3, (rough * k * 0.006) / spec.step), room);
    if (!peak) continue;
    const weight = (Math.min(peak.clear, 200) * k) ** 2;
    sum += (peak.hz / k) * weight;
    total += weight;
    best = Math.max(best, peak.clear);
    loudest = Math.max(loudest, peak.size);
  }
  return total && best > 8 ? { hz: sum / total, level: loudest } : null;
}

// How far a pipe is from the note it should play, in cents: hundredths of a
// semitone, above zero when sharp. Null when it can't be heard. `room` is the
// spectrum of the room with no pipe sounding. A pipe that plays an octave above
// or below its key, as many do, measures just the same.
export function measure(spec, hz, room) {
  let best = { score: 0 };
  for (const octave of [1, 2, 0.5]) {
    for (let c = -WIDEST; c <= WIDEST; c += 2) {
      const rough = hz * octave * 2 ** (c / 1200);
      const score = fits(spec, rough) * (octave === 1 ? 1 : 0.8);
      if (score > best.score) best = { score, rough, octave };
    }
  }
  if (!best.rough) return null;
  const found = refine(spec, best.rough, room);
  if (!found) return null;
  const cents = centsBetween(found.hz, hz * best.octave);
  return Math.abs(cents) > WIDEST + 10 ? null : { cents, level: found.level };
}

// Works out which note is sounding, when nobody has said. The octave can be
// mistaken; the note and its cents aren't affected by that.
export function identify(spec, a4 = 440, room) {
  let best = { score: 0 };
  for (let tenth = 330; tenth <= 1080; tenth += 0.4) { // tenths of a semitone, C♯2 less a bit to C7
    const rough = hzOf(tenth / 10, a4);
    const score = fits(spec, rough);
    if (score > best.score) best = { score, rough };
  }
  const found = best.rough && refine(spec, best.rough, room);
  if (!found) return null;
  const exact = 69 + centsBetween(found.hz, a4) / 100;
  const note = Math.round(exact);
  return { note, cents: (exact - note) * 100, level: found.level };
}

// The pitch a set of pipes agrees on, as the A they'd tune to. The middle one of
// them is taken, so a few that are badly out don't matter.
export const pitchOf = (cents) => 440 * 2 ** (median(cents) / 1200);
