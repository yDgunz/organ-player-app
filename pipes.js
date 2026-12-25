// The row of organ pipes that light up as the notes sound, one for each note.
// The tallest stand in the middle and neighbours in pitch stand on opposite
// sides, as in many organs.

export class Pipes {
  constructor(element) {
    this.element = element;
    this.lit = new Set();
  }

  build(low, count) {
    this.low = low;
    this.pipes = Array.from({ length: count }, (_, i) => {
      const pipe = document.createElement('span');
      pipe.style.height = `${Math.round(100 - 66 * (i / (count - 1)) ** 0.8)}%`;
      return pipe;
    });
    const left = this.pipes.filter((_, i) => i % 2).reverse();
    const right = this.pipes.filter((_, i) => i % 2 === 0);
    this.element.replaceChildren(...left, ...right);
    this.lit.clear();
  }

  show(notes) {
    const now = new Set(notes.map((n) => this.pipes[n - this.low]).filter(Boolean));
    for (const pipe of this.lit) if (!now.has(pipe)) pipe.classList.remove('sounding');
    for (const pipe of now) if (!this.lit.has(pipe)) pipe.classList.add('sounding');
    this.lit = now;
  }
}
