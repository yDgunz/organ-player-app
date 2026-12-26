// What the tuner listens with: the real microphone, or a make-believe organ for
// practice. Both give the latest moment of sound as { samples, rate }.

const POINTS = 32768;

export class Microphone {
  async open() {
    if (!navigator.mediaDevices?.getUserMedia) throw new DOMException('', 'NotFoundError');
    // Voice clean-up would treat a steady organ note as noise and remove it.
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    if (this.closed) return stream.getTracks().forEach((t) => t.stop());
    this.stream = stream;
    this.ctx = new AudioContext();
    await this.ctx.resume();
    this.rate = this.ctx.sampleRate;
    this.analyser = new AnalyserNode(this.ctx, { fftSize: this.rate < POINTS ? POINTS / 2 : POINTS });
    this.input = this.ctx.createMediaStreamSource(stream);
    this.input.connect(this.analyser);
    this.window = (this.analyser.fftSize / this.rate) * 1000; // ms of sound in each reading
  }

  hear() {
    const samples = new Float32Array(this.analyser.fftSize);
    this.analyser.getFloatTimeDomainData(samples);
    return { samples, rate: this.rate };
  }

  close() {
    this.closed = true;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.ctx?.close();
  }
}

const TONES = [1, 0.5, 0.28, 0.16, 0.08, 0.05];

// 49 pipes with their own faults: the whole organ a little sharp, as on a warm
// day, some pipes badly out and one that doesn't speak.
export class PracticeOrgan {
  constructor(count, low, random = Math.random) {
    this.low = low;
    this.cents = Array.from({ length: count }, () => 7 + (random() - 0.5) * 4);
    const pipes = Array.from({ length: count }, (_, i) => i).filter((i) => i % 7 !== 3);
    const take = () => pipes.splice(Math.floor(random() * pipes.length), 1)[0];
    for (let i = 0; i < 8; i++) this.cents[take()] += (random() < 0.5 ? -1 : 1) * (9 + random() * 28);
    this.silent = take();
    this.rate = 24000;
    this.window = 683;
    this.ring = new Float32Array(16384);
    this.phase = 0;
    this.pipe = null;
  }

  async open() {
    this.ctx = new AudioContext();
    this.ctx.resume();
    this.wave = this.ctx.createPeriodicWave(new Float32Array(TONES.length + 1), new Float32Array([0, ...TONES]));
    this.last = performance.now();
    this.closed = false;
  }

  hz(pipe) { return 440 * 2 ** ((this.low + pipe - 69 + this.cents[pipe] / 100) / 12); }

  play(pipe) {
    this.#catchUp();
    this.release();
    this.pipe = pipe;
    if (pipe === this.silent || !this.ctx) return;
    this.voice = new OscillatorNode(this.ctx, { frequency: this.hz(pipe) });
    this.voice.setPeriodicWave(this.wave);
    this.gain = new GainNode(this.ctx, { gain: 0 });
    this.gain.gain.setTargetAtTime(0.12, this.ctx.currentTime, 0.02);
    this.voice.connect(this.gain).connect(this.ctx.destination);
    this.voice.start();
  }

  release() {
    this.#catchUp();
    this.pipe = null;
    if (!this.voice) return;
    this.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.03);
    this.voice.stop(this.ctx.currentTime + 0.3);
    this.voice = null;
  }

  // Moves the collar of a pipe, which changes its pitch at once.
  tune(pipe, cents) {
    this.#catchUp();
    this.cents[pipe] = cents;
    if (this.pipe === pipe) this.voice?.frequency.setTargetAtTime(this.hz(pipe), this.ctx.currentTime, 0.01);
  }

  // Makes the sound of the time since it was last asked, with a hissing blower.
  #catchUp() {
    const now = performance.now();
    const n = Math.min(this.ring.length, Math.round(((now - (this.last ?? now)) / 1000) * this.rate));
    this.last = now;
    if (!n) return;
    this.ring.copyWithin(0, n);
    const sounding = this.pipe !== null && this.pipe !== this.silent;
    const turn = sounding ? (2 * Math.PI * this.hz(this.pipe)) / this.rate : 0;
    for (let i = this.ring.length - n; i < this.ring.length; i++) {
      let x = (Math.random() - 0.5) * 0.02;
      if (sounding) {
        this.phase += turn;
        for (let k = 0; k < TONES.length; k++) x += 0.1 * TONES[k] * Math.sin(this.phase * (k + 1));
      }
      this.ring[i] = x;
    }
  }

  hear() {
    this.#catchUp();
    return { samples: this.ring, rate: this.rate };
  }

  close() {
    this.release();
    this.closed = true;
    const { ctx } = this;
    setTimeout(() => ctx?.close(), 400); // let the last note die away
    this.ctx = null;
  }
}
