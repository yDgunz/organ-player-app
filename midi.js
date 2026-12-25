// Standard MIDI File parser. Returns every message the organ should receive,
// in file order, with its time in milliseconds.

export class NotMidiError extends Error {}

const tagAt = (b, i) => String.fromCharCode(b[i], b[i + 1], b[i + 2], b[i + 3]);

export function parseMidi(buffer) {
  const b = new Uint8Array(buffer);
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);

  let p = 0;
  if (b.length > 20 && tagAt(b, 0) === 'RIFF') p = 20; // .rmi wrapper
  if (b.length < p + 14 || tagAt(b, p) !== 'MThd') throw new NotMidiError('No MIDI header');

  const headerLength = view.getUint32(p + 4);
  const division = view.getUint16(p + 12);
  p += 8 + headerLength;

  const events = []; // { tick, data } or { tick, tempo }
  while (p + 8 <= b.length) {
    const tag = tagAt(b, p);
    const start = p + 8;
    const end = Math.min(start + view.getUint32(p + 4), b.length);
    if (tag === 'MTrk') readTrack(b, start, end, events);
    p = end;
  }

  // Array.sort is stable, so simultaneous messages keep their file order.
  events.sort((x, y) => x.tick - y.tick);

  const smpte = division & 0x8000;
  const fps = smpte ? 256 - (division >> 8) : 0;
  let msPerTick = smpte
    ? 1000 / ((fps === 29 ? 29.97 : fps) * (division & 0xff))
    : 500 / (division || 480);

  const messages = [];
  let time = 0;
  let tick = 0;
  for (const e of events) {
    time += (e.tick - tick) * msPerTick;
    tick = e.tick;
    if (e.data) messages.push({ time, data: e.data });
    else if (!smpte) msPerTick = e.tempo / 1000 / (division || 480);
  }

  if (!messages.some((m) => (m.data[0] & 0xf0) === 0x90 && m.data[2] > 0)) {
    throw new NotMidiError('No notes');
  }
  return { messages, duration: messages.at(-1).time };
}

function readTrack(b, p, end, events) {
  let tick = 0;
  let status = 0;
  let sysex = null; // a system-exclusive message split over several events

  const varLength = () => {
    let v = 0;
    while (p < end) {
      const c = b[p++];
      v = v * 128 + (c & 0x7f);
      if (c < 0x80) break;
    }
    return v;
  };

  while (p < end) {
    tick += varLength();
    if (p >= end) return;
    if (b[p] >= 0x80) status = b[p++];

    if (status === 0xff) {
      const type = b[p++];
      const length = varLength();
      if (type === 0x2f) return;
      if (type === 0x51 && length === 3 && p + 3 <= end) {
        events.push({ tick, tempo: (b[p] << 16) | (b[p + 1] << 8) | b[p + 2] });
      }
      p += length;
      status = 0;
    } else if (status === 0xf0 || status === 0xf7) {
      const length = varLength();
      const bytes = b.subarray(p, Math.min(p + length, end));
      p += length;
      if (status === 0xf0) sysex = [0xf0, ...bytes];
      else if (sysex) sysex.push(...bytes);
      if (sysex && sysex.at(-1) === 0xf7) {
        events.push({ tick, data: sysex });
        sysex = null;
      }
      status = 0;
    } else if (status >= 0x80 && status < 0xf0) {
      const kind = status & 0xf0;
      const size = kind === 0xc0 || kind === 0xd0 ? 1 : 2;
      if (p + size > end) return;
      const data = [status, ...b.subarray(p, p + size)];
      p += size;
      if (data.every((v, i) => i === 0 || v < 0x80)) events.push({ tick, data });
    } else {
      return; // damaged track: keep what was read so far
    }
  }
}

const text = (s) => [...s].map((c) => c.charCodeAt(0));
const u32 = (n) => [n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255];
const delta = (n) => {
  const bytes = [n & 127];
  while ((n >>= 7)) bytes.unshift((n & 127) | 128);
  return bytes;
};

// Makes a MIDI file from [{ time, data }], in order of time. It has 500 ticks a
// beat at 120 beats a minute, so that one tick is one millisecond.
export function writeMidi(messages) {
  const track = [0, 0xff, 0x51, 3, 0x07, 0xa1, 0x20];
  let now = 0;
  for (const { time, data } of messages) {
    const t = Math.round(time);
    track.push(...delta(t - now), ...data);
    now = t;
  }
  track.push(0, 0xff, 0x2f, 0);
  return Uint8Array.from([
    ...text('MThd'), ...u32(6), 0, 0, 0, 1, 500 >> 8, 500 & 255,
    ...text('MTrk'), ...u32(track.length), ...track,
  ]);
}
