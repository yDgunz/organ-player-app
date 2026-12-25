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
// silence to be heard again. Where two voices share a key, join them up, with a
// short gap wherever the note is struck afresh.
export function tidy(notes) {
  const keys = new Map();
  for (const n of [...notes].sort((a, b) => a.start - b.start)) {
    const key = n.part * 128 + n.note;
    if (!keys.has(key)) keys.set(key, []);
    const line = keys.get(key);
    const last = line.at(-1);
    if (last && n.start - last.start < 30) {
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

// The starter songs are written for part 0 (main keyboard), 1 (second keyboard)
// and 2 (pedals). Send each to the channel this organ uses for it.
export function assignChannels(song, channels) {
  const notes = toNotes(song.messages, song.duration)
    .map((n) => ({ ...n, part: channels[n.part] ?? channels[0] }));
  return { messages: toMessages(tidy(notes)), duration: song.duration };
}
