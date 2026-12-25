// Working with notes that have a start and an end, rather than separate
// press and release messages.

// -> [{ part, note, start, end }], where part is the MIDI channel (0-15)
export function toNotes(messages, duration) {
  const notes = [];
  const held = new Map();
  for (const { time, data: [status, note, velocity] } of messages) {
    const kind = status & 0xf0;
    if (kind !== 0x90 && kind !== 0x80) continue;
    const part = status & 0x0f;
    const key = part * 128 + note;
    if (held.has(key)) {
      held.get(key).end = time;
      held.delete(key);
    }
    if (kind === 0x90 && velocity > 0) {
      const n = { part, note, start: time, end: duration };
      notes.push(n);
      held.set(key, n);
    }
  }
  return notes.filter((n) => n.end > n.start);
}

// One organ key can't be pressed twice at once, and a pipe needs a moment of
// silence to be heard again. Where two parts share a key, join them up, with a
// short gap wherever the note is struck afresh. Part 0 has the tune: when an
// accompanying part lands on a note the tune is holding, the tune holds on.
export function tidy(notes) {
  const keys = new Map();
  for (const n of [...notes].sort((a, b) => a.start - b.start || a.part - b.part)) {
    if (!keys.has(n.note)) keys.set(n.note, []);
    const line = keys.get(n.note);
    const last = line.at(-1);
    if (last && (n.start - last.start < 30 || (n.part > last.part && n.start < last.end))) {
      last.end = Math.max(last.end, n.end);
      continue;
    }
    const next = { ...n };
    if (last) {
      next.end = Math.max(next.end, last.end);
      const gap = Math.min(60, (n.start - last.start) / 3);
      last.end = Math.min(last.end, n.start - gap);
    }
    line.push(next);
  }
  return [...keys.values()].flat().sort((a, b) => a.start - b.start);
}

export function toMessages(notes) {
  return notes
    .flatMap((n) => [
      { time: n.start, data: [0x90 | n.part, n.note, 100] },
      { time: n.end, data: [0x80 | n.part, n.note, 0] },
    ])
    .sort((a, b) => a.time - b.time || (a.data[0] & 0x10) - (b.data[0] & 0x10));
}

export const PIPES = 49;

// Rearranges a song for an organ with one keyboard of 49 pipes, the lowest being
// `low`, that listens on `channel`. Notes it has no pipe for move by an octave,
// and so do notes whose pipe is among the `silent` ones.
export function fitToOrgan(song, { channel, low, silent = [] }) {
  const high = low + PIPES - 1;
  const notes = toNotes(song.messages, song.duration).filter((n) => n.part !== 9); // drums
  const missing = (shift) => notes.reduce((sum, n) =>
    sum + (n.note + shift < low || n.note + shift > high ? n.end - n.start : 0), 0);

  // First see whether another key suits the pipes better. Stay put unless it
  // really helps: 1% of the music for every semitone moved.
  const total = notes.reduce((sum, n) => sum + n.end - n.start, 0);
  const cost = (shift) => missing(shift) + Math.abs(shift) * total * 0.01;
  const shift = [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6, 12, -12, 24, -24]
    .reduce((best, s) => (cost(s) < cost(best) ? s : best));

  // Bring down whole phrases that run off the top, not just the notes that do,
  // so that tunes keep their shape.
  const tooHigh = new Map();
  for (const n of notes) {
    if (n.note + shift > high) tooHigh.set(n.part, [...(tooHigh.get(n.part) || []), n.start]);
  }
  const nearTooHigh = (n) => (tooHigh.get(n.part) || []).some((t) => Math.abs(t - n.start) < 1200);

  const fitted = notes.map((n) => {
    let note = n.note + shift;
    if (note - 12 >= low + 24 && nearTooHigh(n)) note -= 12;
    while (note > high) note -= 12;
    while (note < low) note += 12;
    if (silent.includes(note)) {
      const up = note < low + PIPES / 2 ? 12 : -12; // towards the middle first
      const near = [note + up, note - up, note + 2 * up, note - 2 * up];
      note = near.find((x) => x >= low && x <= high && !silent.includes(x)) ?? note;
    }
    return { ...n, note };
  });
  return {
    messages: toMessages(tidy(fitted).map((n) => ({ ...n, part: channel }))),
    duration: song.duration,
  };
}
