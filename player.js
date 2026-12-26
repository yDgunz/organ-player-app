// Plays parsed songs. Messages are handed to `send(data, time)` slightly ahead
// of time so that a busy computer doesn't make the music stumble.

const LOOKAHEAD = 120; // ms
const STALLED = 2000; // ms between ticks that means the computer went to sleep

const isNote = (d) => (d[0] & 0xf0) === 0x90 || (d[0] & 0xf0) === 0x80;
const isOn = (d) => (d[0] & 0xf0) === 0x90 && d[2] > 0;

export class Player {
  constructor({ send, now = () => performance.now(), onEnd = () => {}, onStall = () => {} }) {
    Object.assign(this, { send, now, onEnd, onStall });
    this.song = null;
    this.playing = false;
    this.speed = 1;
    this.pos = 0; // song position (ms) at anchorTime
    this.anchorTime = 0;
    this.lastSent = 0;
    this.sounding = new Map(); // "channel,note" -> [channel, note]
  }

  load(song) {
    this.pause();
    this.song = song;
    this.pos = 0;
    this.needsState = false;
  }

  get position() {
    if (!this.playing) return this.pos;
    const p = this.pos + Math.max(0, this.now() - this.anchorTime) * this.speed;
    return Math.min(p, this.song.duration);
  }

  play() {
    if (!this.song || this.playing) return;
    if (this.pos >= this.song.duration) this.pos = 0;
    this.anchorTime = Math.max(this.now() + 50, this.lastSent + 5);
    this.index = this.song.messages.findIndex((m) => m.time >= this.pos);
    this.#catchUp();
    this.playing = true;
    this.lastTick = this.now();
    this.tick();
  }

  pause() {
    if (!this.playing) return;
    this.pos = this.position;
    this.playing = false;
    this.silence();
  }

  stop() {
    this.pause();
    this.pos = 0;
    this.needsState = false;
  }

  seek(pos) {
    if (!this.song) return;
    const wasPlaying = this.playing;
    this.pause();
    this.pos = Math.min(Math.max(0, pos), this.song.duration);
    this.needsState = true;
    if (wasPlaying) this.play();
  }

  setSpeed(speed) {
    if (this.playing && this.now() > this.anchorTime) {
      this.pos = this.position;
      this.anchorTime = this.now();
    }
    this.speed = speed;
  }

  // Call every 25 ms or so while playing.
  tick() {
    if (!this.playing) return;
    const now = this.now();
    const last = this.lastTick;
    if (now - last > STALLED) {
      this.pos += Math.max(0, last - this.anchorTime) * this.speed;
      this.playing = false;
      this.silence();
      this.onStall(now - last);
      return;
    }
    this.lastTick = now;

    const { messages, duration } = this.song;
    while (this.index < messages.length) {
      const m = messages[this.index];
      const at = this.anchorTime + (m.time - this.pos) / this.speed;
      if (at > now + LOOKAHEAD) break;
      this.#emit(m.data, at);
      this.index++;
    }

    if (this.index >= messages.length && this.position >= duration) {
      this.playing = false;
      this.pos = 0;
      this.needsState = false;
      this.silence();
      this.onEnd();
    }
  }

  // Release every key we are holding, including any already queued to sound.
  silence() {
    const now = this.now();
    const offs = [...this.sounding.values()];
    this.sounding.clear();
    const channels = new Set(offs.map(([ch]) => ch));
    for (const [ch, note] of offs) this.send([0x80 | ch, note, 0], now);
    if (this.lastSent > now) {
      this.lastSent += 1;
      for (const [ch, note] of offs) this.send([0x80 | ch, note, 0], this.lastSent);
    }
    for (const ch of channels) this.send([0xb0 | ch, 123, 0], Math.max(now, this.lastSent));
  }

  // For a stuck note: release every key on every channel, whoever pressed it.
  silenceEverything() {
    this.pause();
    const at = Math.max(this.now(), this.lastSent + 1);
    for (let ch = 0; ch < 16; ch++) this.send([0xb0 | ch, 123, 0], at);
    for (let ch = 0; ch < 16; ch++) {
      for (let note = 0; note < 128; note++) this.send([0x80 | ch, note, 0], at);
    }
    this.lastSent = at;
  }

  // Starting mid-song: put the stops where they should be by now (only needed
  // after a jump) and press the keys that should already be held down.
  #catchUp() {
    const held = new Map();
    const settings = new Map();
    for (let i = 0; i < this.index; i++) {
      const d = this.song.messages[i].data;
      const kind = d[0] & 0xf0;
      if (isNote(d)) {
        const key = `${d[0] & 0x0f},${d[1]}`;
        if (isOn(d)) held.set(key, d);
        else held.delete(key);
      } else if (this.needsState) {
        // Controllers and SysEx can depend on order, so replay them all.
        const key = kind === 0xc0 || kind === 0xe0 || kind === 0xd0 ? d[0] : i;
        settings.delete(key);
        settings.set(key, d);
      }
    }
    for (const d of settings.values()) this.#emit(d, this.anchorTime);
    for (const d of held.values()) this.#emit(d, this.anchorTime);
    this.needsState = false;
  }

  #emit(data, at) {
    // Never earlier than the previous message, or a release could overtake a press.
    this.lastSent = Math.max(at, this.lastSent);
    if (isNote(data)) {
      const ch = data[0] & 0x0f;
      const key = `${ch},${data[1]}`;
      if (isOn(data)) this.sounding.set(key, [ch, data[1]]);
      else this.sounding.delete(key);
    }
    this.send(data, this.lastSent);
  }
}
