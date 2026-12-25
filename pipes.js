// The row of organ pipes that light up as the notes sound. The tallest stand in
// the middle and neighbours in pitch stand on opposite sides, as in many organs.

const LOW = 36;
const HIGH = 96;
const COUNT = 31; // two notes to a pipe

export class Pipes {
  constructor(element) {
    const byPitch = Array.from({ length: COUNT }, (_, i) => {
      const pipe = document.createElement('span');
      pipe.style.height = `${Math.round(100 - 62 * (i / (COUNT - 1)) ** 0.8)}%`;
      return pipe;
    });
    const left = byPitch.filter((_, i) => i % 2).reverse();
    const right = byPitch.filter((_, i) => i % 2 === 0);
    element.replaceChildren(...left, ...right);
    this.pipes = byPitch;
    this.lit = new Set();
  }

  show(notes) {
    const now = new Set();
    for (const note of notes) {
      const n = Math.min(HIGH, Math.max(LOW, note));
      now.add(this.pipes[(n - LOW) >> 1]);
    }
    for (const pipe of this.lit) if (!now.has(pipe)) pipe.classList.remove('sounding');
    for (const pipe of now) if (!this.lit.has(pipe)) pipe.classList.add('sounding');
    this.lit = now;
  }
}
