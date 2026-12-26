// Where the music goes: a USB MIDI output, or the computer's own speaker when
// no organ is plugged in.

const PORT_KEY = 'organ-port';
const isLoopback = (port) => /midi through/i.test(port.name || '');

export class Organ {
  constructor(onChange) {
    this.onChange = onChange;
    this.access = null;
    this.port = null;
    this.problem = navigator.requestMIDIAccess ? null : 'unsupported'; // or 'denied'
    this.speaker = new Speaker();
  }

  // True when connecting won't make the browser ask a question.
  async alreadyAllowed() {
    try {
      return (await navigator.permissions.query({ name: 'midi', sysex: true })).state === 'granted';
    } catch {
      return false;
    }
  }

  async connect() {
    if (!navigator.requestMIDIAccess) {
      this.problem = 'unsupported';
    } else {
      try {
        // SysEx is included because some organs set their stops with it.
        this.access = await navigator.requestMIDIAccess({ sysex: true });
        this.access.onstatechange = () => this.#choose();
        this.problem = null;
      } catch {
        this.problem = 'denied';
      }
    }
    this.#choose();
  }

  get ports() {
    return this.access
      ? [...this.access.outputs.values()].filter((p) => p.state === 'connected')
      : [];
  }

  use(id) {
    const port = this.ports.find((p) => p.id === id);
    if (port) localStorage.setItem(PORT_KEY, port.name);
    this.#choose();
  }

  #choose() {
    const before = this.port;
    const saved = localStorage.getItem(PORT_KEY);
    const ports = this.ports;
    this.port = ports.find((p) => p.name === saved) || ports.find((p) => !isLoopback(p)) || null;
    this.onChange(before, this.port);
  }

  send = (data, time) => {
    if (!this.port) return this.speaker.send(data, time);
    try {
      this.port.send(data, time);
    } catch (e) {
      console.warn('Could not send', data, e); // unplugged mid-song; onChange follows
    }
  };
}

class Speaker {
  voices = new Map();

  // Browsers only allow sound that starts from a click.
  wake() {
    if (!this.ctx) {
      // Without this an iPhone stays quiet when its ringer is switched off.
      if (navigator.audioSession) navigator.audioSession.type = 'playback';
      this.ctx = new AudioContext();
      this.out = new DynamicsCompressorNode(this.ctx);
      this.out.connect(this.ctx.destination);
      const harmonics = new Float32Array([0, 1, 0.6, 0.15, 0.35, 0, 0.1, 0, 0.15]);
      this.wave = this.ctx.createPeriodicWave(new Float32Array(harmonics.length), harmonics);
    }
    this.ctx.resume();
  }

  send([status, note, velocity], time) {
    if (!this.ctx) return;
    const kind = status & 0xf0;
    const channel = status & 0x0f;
    if ((kind !== 0x80 && kind !== 0x90) || channel === 9) return;
    const at = this.ctx.currentTime + Math.max(0, time - performance.now()) / 1000;
    const key = channel * 128 + note;

    const old = this.voices.get(key);
    if (old) {
      const end = Math.max(at, old.start + 0.02);
      old.gain.gain.setTargetAtTime(0, end, 0.03);
      old.osc.stop(end + 0.3);
      this.voices.delete(key);
    }
    if (kind === 0x90 && velocity > 0) {
      const osc = new OscillatorNode(this.ctx, { frequency: 440 * 2 ** ((note - 69) / 12) });
      osc.setPeriodicWave(this.wave);
      const gain = new GainNode(this.ctx, { gain: 0 });
      gain.gain.setTargetAtTime(0.09, at, 0.015);
      osc.connect(gain).connect(this.out);
      osc.start(at);
      this.voices.set(key, { osc, gain, start: at });
    }
  }
}
