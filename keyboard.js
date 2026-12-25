// An on-screen keyboard with one key for each pipe.

export const NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const isBlack = (note) => NAMES[note % 12].length > 1;
export const noteName = (note) => `${NAMES[note % 12]}${Math.floor(note / 12) - 1}`;

// Notes above the top pipe come down an octave.
export function chordNotes(root, steps, low, count) {
  const notes = steps.map((step) => {
    let note = root + step;
    while (note >= low + count) note -= 12;
    return note;
  });
  return [...new Set(notes)].sort((a, b) => a - b);
}

export class Keyboard {
  // onPress(note) and onRelease(note) make the sound; onPlay(root, notes) hears
  // of each key played. latched() says whether notes should stay on until
  // they're pressed again, and chord() gives the steps each key plays.
  constructor(element, { onPress, onRelease, onPlay, latched, chord }) {
    Object.assign(this, { element, onPress, onRelease, onPlay, latched, chord });
    this.keys = new Map();
    this.held = new Map(); // each key being played, and the notes it sounds
    this.down = new Set(); // every note sounding
  }

  build(low, count) {
    this.releaseAll();
    this.keys.clear();
    Object.assign(this, { low, count });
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
    if (!this.latched()) return this.press(note, this.chord());
    const again = this.held.has(note);
    if (again) this.release(note);
    // Chords left on would pile up into a muddle, so a new one takes over.
    else {
      if (this.chord().length > 1) this.releaseAll();
      this.press(note, this.chord());
    }
  }

  #finish(note) {
    if (!this.latched()) this.release(note);
  }

  // Plays the note, or a chord built on it from the given steps above it.
  press(root, steps = [0]) {
    if (this.held.has(root)) return;
    const notes = chordNotes(root, steps, this.low, this.count);
    this.held.set(root, notes);
    for (const note of notes) {
      if (this.down.has(note)) continue; // another chord has it on already
      this.down.add(note);
      this.keys.get(note).setAttribute('aria-pressed', 'true');
      this.onPress(note);
    }
    this.onPlay(root, notes);
  }

  release(root) {
    const notes = this.held.get(root);
    if (!notes) return;
    this.held.delete(root);
    const wanted = new Set([...this.held.values()].flat());
    for (const note of notes) {
      if (wanted.has(note)) continue;
      this.down.delete(note);
      this.keys.get(note).setAttribute('aria-pressed', 'false');
      this.onRelease(note);
    }
  }

  releaseAll() {
    for (const root of [...this.held.keys()]) this.release(root);
  }
}
