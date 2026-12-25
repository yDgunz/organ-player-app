// An on-screen keyboard with one key for each pipe.

const NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const isBlack = (note) => NAMES[note % 12].length > 1;
export const noteName = (note) => `${NAMES[note % 12]}${Math.floor(note / 12) - 1}`;

export class Keyboard {
  // onPress(note) and onRelease(note) make the sound; latched() says whether
  // notes should stay on until they're pressed again.
  constructor(element, { onPress, onRelease, latched }) {
    Object.assign(this, { element, onPress, onRelease, latched });
    this.keys = new Map();
    this.down = new Set();
  }

  build(low, count) {
    this.releaseAll();
    this.keys.clear();
    const notes = Array.from({ length: count }, (_, i) => low + i);
    const whites = notes.filter((n) => !isBlack(n)).length;
    let white = 0;
    this.element.replaceChildren(...notes.map((note, i) => {
      const key = document.createElement('button');
      key.type = 'button';
      key.className = isBlack(note) ? 'black' : 'white';
      key.tabIndex = i ? -1 : 0; // arrow keys move between them
      key.setAttribute('aria-label', `${noteName(note)}, pipe ${i + 1}`);
      key.setAttribute('aria-pressed', 'false');
      if (isBlack(note)) {
        key.style.left = `${((white - 0.31) / whites) * 100}%`;
        key.style.width = `${(0.62 / whites) * 100}%`;
      } else {
        key.style.left = `${(white / whites) * 100}%`;
        key.style.width = `${(1 / whites) * 100}%`;
        if (note % 12 === 0) key.textContent = noteName(note);
        white++;
      }
      key.onpointerdown = (e) => {
        if (e.button) return;
        key.setPointerCapture(e.pointerId); // so letting go anywhere counts
        this.#start(note);
      };
      key.onlostpointercapture = () => this.#finish(note);
      key.oncontextmenu = (e) => e.preventDefault(); // a long touch is just a long note
      key.onkeydown = (e) => this.#keyDown(e, note);
      key.onkeyup = (e) => {
        if (e.key === ' ' || e.key === 'Enter') this.#finish(note);
      };
      key.onblur = () => this.#finish(note);
      this.keys.set(note, key);
      return key;
    }));
  }

  #keyDown(e, note) {
    const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
    if (step) {
      e.preventDefault();
      const next = this.keys.get(note + step);
      if (!next) return;
      this.keys.get(note).tabIndex = -1;
      next.tabIndex = 0;
      next.focus();
    } else if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      if (!e.repeat) this.#start(note);
    }
  }

  #start(note) {
    if (this.latched() && this.down.has(note)) this.release(note);
    else this.press(note);
  }

  #finish(note) {
    if (!this.latched()) this.release(note);
  }

  press(note) {
    if (this.down.has(note)) return;
    this.down.add(note);
    this.keys.get(note)?.setAttribute('aria-pressed', 'true');
    this.onPress(note);
  }

  release(note) {
    if (!this.down.delete(note)) return;
    this.keys.get(note)?.setAttribute('aria-pressed', 'false');
    this.onRelease(note);
  }

  releaseAll() {
    for (const note of [...this.down]) this.release(note);
  }
}
