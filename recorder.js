// Writes down what's played on the on-screen keyboard. The clock starts at the
// first note, so there's no hurry after pressing Record.

import { writeMidi } from './midi.js';

export class Recorder {
  constructor(now = () => performance.now()) {
    this.now = now;
    this.messages = null; // null when not recording
  }

  get on() { return !!this.messages; }
  start() { this.messages = []; }

  hear(data) {
    if (!this.messages) return;
    if (!this.messages.length) this.began = this.now();
    this.messages.push({ time: this.now() - this.began, data });
  }

  // The recording as a MIDI file, or null if nothing was played.
  finish() {
    const messages = this.messages;
    this.messages = null;
    return messages?.length ? writeMidi(messages).buffer : null;
  }
}
