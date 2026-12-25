const str = (s) => [...s].map((c) => c.charCodeAt(0));
const u32 = (n) => [n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255];
export const midiFile = (tracks, division = 480) => new Uint8Array([
  ...str('MThd'), ...u32(6), 0, 1, 0, tracks.length, division >> 8, division & 255,
  ...tracks.flatMap((t) => [...str('MTrk'), ...u32(t.length), ...t]),
]);
export const END = [0, 0xff, 0x2f, 0];
