// Turns the converted source files into the starter songs in songs/.
//
//   node tools/build-songs.mjs <folder>
//
// <folder> holds one MIDI file per entry in tools/songs.json, made from:
//  - Open Hymnal Project (github.com/mzealey/openhymnal):
//      abc2midi tune.abc -NFER -o <id>.mid
//    (-NFER matters: fermatas are only marked on some voices, and stretching
//    just those puts the voices out of step.)
//  - Mutopia Project (github.com/MutopiaProject/MutopiaProject):
//      convert-ly -e piece.ly, then lilypond -dno-print-pages piece.ly
//
// Only notes are kept. Program changes and controllers are dropped because on a
// real organ they can change the stops.

import fs from 'node:fs';
import path from 'node:path';
import { parseMidi } from '../midi.js';
import { toNotes, tidy, toMessages } from '../notes.js';

const source = process.argv[2];
const out = new URL('../songs/', import.meta.url);
const list = JSON.parse(fs.readFileSync(new URL('songs.json', import.meta.url)));

const MANUAL = [36, 96]; // the 61 keys of an organ keyboard
const PEDAL = [36, 67]; // and the 32 pedals
const fold = (note, [low, high]) => {
  while (note < low) note += 12;
  while (note > high) note -= 12;
  return note;
};

// Notes of each track, as [{ note, start, end }]
function readTracks(file) {
  const b = new Uint8Array(fs.readFileSync(file));
  const view = new DataView(b.buffer);
  const chunks = [];
  for (let p = 14; p + 8 <= b.length; p += 8 + view.getUint32(p + 4)) {
    chunks.push(b.slice(p, p + 8 + view.getUint32(p + 4)));
  }
  return chunks.map((chunk, i) => {
    // Track 0 has the tempo, so read each track along with it.
    const tracks = i ? [chunks[0], chunk] : [chunk];
    const header = b.slice(0, 14);
    header[11] = tracks.length;
    try {
      const song = parseMidi(Buffer.concat([header, ...tracks]));
      return toNotes(song.messages, song.duration);
    } catch {
      return [];
    }
  });
}

const endOf = (notes) => Math.max(...notes.map((n) => n.end));

function hymn(tracks, { verses }) {
  // All the voices on the main keyboard, with the bass doubled on the pedals.
  const used = tracks.filter((t) => t.length > 1);
  const bass = used.at(-1);
  const pedal = bass
    .filter((n) => !bass.some((o) => o !== n && Math.abs(o.start - n.start) < 5 && o.note < n.note))
    .map((n) => ({ ...n, part: 2 }));
  const verse = [...tracks.flat().map((n) => ({ ...n, part: 0 })), ...pedal];
  const end = endOf(verse);
  const notes = [];
  for (let v = 0; v < verses; v++) {
    const at = v * (end + 1100); // hold the last chord a little, then breathe
    const hold = v === verses - 1 ? 1800 : 500;
    for (const n of verse) {
      notes.push({ ...n, start: n.start + at, end: n.end + at + (n.end > end - 5 ? hold : 0) });
    }
  }
  return notes;
}

function piece(tracks, { parts, times = 1 }) {
  const once = parts.flatMap((numbers, part) =>
    numbers.flatMap((i) => tracks[i].map((n) => ({ ...n, part }))));
  const end = endOf(once);
  return Array.from({ length: times }, (_, t) =>
    once.map((n) => ({ ...n, start: n.start + t * end, end: n.end + t * end }))).flat();
}

const text = (s) => [...Buffer.from(s, 'latin1')];
const u32 = (n) => [n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255];
const delta = (n) => {
  const bytes = [n & 127];
  while ((n >>= 7)) bytes.unshift((n & 127) | 128);
  return bytes;
};

// 500 ticks a beat at 120 beats a minute, so that one tick is one millisecond.
function writeMidi(messages) {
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

for (const f of fs.readdirSync(out)) if (f.endsWith('.mid')) fs.unlinkSync(new URL(f, out));

const index = [];
const credits = [];
for (const entry of list) {
  const tracks = readTracks(path.join(source, `${entry.id}.mid`));
  const isHymn = !entry.parts;
  const speed = entry.speed || 1;
  let notes = (isHymn ? hymn(tracks, entry) : piece(tracks, entry)).map((n) => ({
    part: n.part,
    note: fold(n.note, n.part === 2 ? PEDAL : MANUAL),
    start: n.start / speed,
    end: n.end / speed,
  }));
  const first = Math.min(...notes.map((n) => n.start));
  notes = tidy(notes.map((n) => ({ ...n, start: n.start - first, end: n.end - first })));
  const messages = toMessages(notes);
  const file = `${entry.id}.mid`;
  fs.writeFileSync(new URL(file, out), writeMidi(messages));
  index.push({ file, title: entry.title, by: entry.by, group: entry.group, duration: Math.round(endOf(notes)) });
  credits.push(entry);
}
fs.writeFileSync(new URL('index.json', out), `[\n${index.map((s) => `  ${JSON.stringify(s)}`).join(',\n')}\n]\n`);

const LICENSES = {
  'CC0-1.0': '[public domain (CC0)](https://creativecommons.org/publicdomain/zero/1.0/)',
  'CC-BY-SA-4.0': '[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)',
};
const hymns = credits.filter((c) => !c.typesetter);
const pieces = credits.filter((c) => c.typesetter);
fs.writeFileSync(new URL('CREDITS.md', out), `# Where the starter songs come from

These files were converted to MIDI and changed for this app: the voices were
assigned to keyboards and pedals, notes outside an organ's range were moved by an
octave, some tempos were altered, and hymns repeat for several verses. Each file
here is under the same terms as its source. "Public domain" is as stated by the
source, and refers to the United States.

## Hymns and carols

From the [Open Hymnal Project](http://openhymnal.org/), whose scores state that
they are in the public domain.

${hymns.map((c) => `- ${c.title} (${c.by})`).join('\n')}

## Classical and ragtime

From the [Mutopia Project](https://www.mutopiaproject.org/).

| Piece | Composer | Typeset by | Terms | Reference |
|---|---|---|---|---|
${pieces.map((c) => `| ${c.title} | ${c.by} | ${c.typesetter} | ${LICENSES[c.license]} | ${c.ref} |`).join('\n')}
`);
console.log(`${index.length} songs, ${Math.round(index.reduce((s, x) => s + x.duration, 0) / 60000)} minutes`);
