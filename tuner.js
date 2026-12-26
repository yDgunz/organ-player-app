// Tuning: holds a pipe on, listens to it, and shows how far out it is.

import { spectrum, measure, identify, hzOf, median } from './pitch.js';
import { Microphone, PracticeOrgan } from './ears.js';
import { noteName, NAMES } from './keyboard.js';
import { drawReport, wordsFor, OUT } from './report.js';

const $ = (id) => document.getElementById(id);
export const IN_TUNE = 3; // cents: what to aim for at the pipe
const STEADY = 3000; // ms in tune before a pipe counts as done
const BLINK = 120; // ms between readings
const SPEAK = 350; // ms for a pipe to settle
const FRESH = 2 * 3600 * 1000; // the organ's pitch drifts as the room warms up
const SAMPLE = [10, 17, 24, 31, 38]; // pipes that show the organ's own pitch

// Where the last report of each kind is kept, by the button that shows it.
const REPORTS = { lastReal: 'tuning-report', lastPractice: 'practice-report' };

class Stopped extends Error {}

export const aFor = (cents) => (440 * 2 ** (cents / 1200)).toFixed(1);

const sortPipes = ({ cents }) => ({
  out: cents.flatMap((c, i) => (c !== null && Math.abs(c) > OUT ? [i] : [])),
  missed: cents.flatMap((c, i) => (c === null ? [i] : [])),
});
const whenOf = ({ at }) => new Date(at).toLocaleString([], { dateStyle: 'long', timeStyle: 'short' });
function summaryOf(report) {
  const { out, missed } = sortPipes(report);
  const pipes = (n) => `${n} ${n === 1 ? 'pipe' : 'pipes'}`;
  return [
    out.length ? `${pipes(out.length)} to tune.` : 'Every pipe that was heard is in tune.',
    `${pipes(report.cents.length - out.length - missed.length)} in tune.`,
    missed.length ? `${pipes(missed.length)} not heard.` : '',
  ].join(' ').trim();
}

export class Tuner {
  // send(data) goes to the organ. pipes holds the owner's notes on his pipes:
  // { get(), mark(pipe, state) }. onActive() hears when listening starts or ends.
  constructor({ count, setup, send, pipes, connected, onActive }) {
    Object.assign(this, { count, setup, send, pipes, connected, onActive });
    this.run = 0; // whatever began under an older number has been stopped
    this.active = false;
    this.pitch = {}; // the organ's own pitch, for the real one and the practice one
    $('tunePractice').onchange = () => { this.stop(); this.home(); };
    $('tuneOne').onclick = () => this.tune();
    $('tuneList').onclick = () => this.tune(this.outOfTune());
    $('tuneAll').onclick = () => this.check();
    $('tuneListen').onclick = () => this.listen();
    for (const [id, key] of Object.entries(REPORTS)) {
      $(id).onclick = () => { this.stop(); this.report = this.lastReport(key); this.showReport(); };
    }
    $('tuneBack').onclick = () => { this.stop(); this.home(); };
    $('pipeDown').onclick = () => this.step(-1);
    $('pipeUp').onclick = () => this.step(1);
    $('pipePick').onchange = (e) => { this.list = null; this.goTo(Number(e.target.value)); };
    $('collar').oninput = (e) => this.practice.tune(this.pipe, Number(e.target.value));
    const tap = (cents) => () => { $('collar').value = Number($('collar').value) + cents; $('collar').oninput({ target: $('collar') }); };
    $('tapUp').onclick = tap(-1);
    $('tapDown').onclick = tap(1);
    $('tuneThese').onclick = () => this.tune(sortPipes(this.report).out);
    $('checkAgain').onclick = () => this.check();
    $('printReport').onclick = () => print();
    $('tunerDialog').onclose = () => this.stop();
  }

  get practising() { return $('tunePractice').checked; }
  get marks() { return this.practising ? this.practiceMarks : this.pipes.get(); }
  mark(pipe, state) {
    if (!this.practising) return this.pipes.mark(pipe, state);
    if (state) this.practiceMarks[pipe] = state;
    else delete this.practiceMarks[pipe];
  }

  outOfTune() {
    return Object.keys(this.marks).filter((i) => this.marks[i] === 'tune').map(Number);
  }

  open() {
    if (this.practice?.low !== this.setup.low) {
      this.practice = new PracticeOrgan(this.count, this.setup.low);
      this.practiceMarks = {};
      this.practiceSince = Date.now();
      delete this.pitch.practice;
    }
    $('tunePractice').checked = !this.connected();
    this.home();
    $('tunerDialog').showModal();
  }

  // ---- Screens ----

  show(screen) {
    for (const id of ['tuneHome', 'tuneDial', 'tuneCheck', 'tuneReport']) $(id).hidden = id !== screen;
    $('tuneBack').hidden = screen === 'tuneHome';
    $('tuneBack').textContent = screen === 'tuneReport' ? 'Go back' : 'Stop and go back';
    $('tunerDialog').scrollTop = 0;
  }

  home(message) {
    const { practising } = this;
    $('tunerTitle').textContent = 'Tuning';
    $('tuneMessage').textContent = message || (practising
      ? 'This is a make-believe organ with some pipes out of tune. Nothing you do here touches the real one.'
      : this.connected()
        ? 'Put the computer near the pipes. If the organ has more than one stop, pull out just one.'
        : 'The organ isn’t connected, so the notes will come from this computer’s speaker.');
    for (const [id, key] of Object.entries(REPORTS)) {
      const report = this.lastReport(key);
      $(id).hidden = !report;
      if (report) $(id).querySelector('span').textContent = `${whenOf(report)}: ${summaryOf(report)}`;
    }
    const out = this.outOfTune().length;
    $('tuneList').hidden = !out;
    $('tuneListCount').textContent = out === 1 ? 'the 1 pipe' : `the ${out} pipes`;
    this.show('tuneHome');
  }

  lastReport(key) {
    try {
      const r = JSON.parse(localStorage.getItem(key));
      return r?.cents?.length === this.count ? r : null;
    } catch {
      return null;
    }
  }

  // ---- Listening ----

  // Runs `work`, which ends early if anything else is started or stopped meanwhile.
  async begin(work, ears = this.practising ? this.practice : new Microphone()) {
    this.stop();
    const run = ++this.run;
    this.ears = ears;
    this.active = true;
    this.onActive();
    this.room = null;
    const current = () => { if (run !== this.run) throw new Stopped(); };
    this.wait = async (ms) => { await new Promise((r) => { setTimeout(r, ms); }); current(); };
    try {
      await ears.open();
      current();
      await work();
    } catch (e) {
      if (e instanceof Stopped || run !== this.run) return;
      this.stop();
      if (e.name === 'NotAllowedError') this.home('Chrome isn’t allowed to use the microphone. Click the icon near the top of the window, beside the app’s name or web address, allow the microphone, then try again.');
      else if (e.name === 'NotFoundError') this.home('This computer doesn’t seem to have a microphone.');
      else { console.error(e); this.home('Something went wrong with the microphone. Close the app, open it again and try once more.'); }
    }
  }

  stop() {
    this.run++;
    this.hold(null);
    this.ears?.close();
    this.ears = null;
    if (!this.active) return;
    this.active = false;
    this.onActive();
  }

  // Sounds one pipe, or none.
  hold(pipe) {
    if (this.held != null) {
      if (this.ears === this.practice) this.ears.release();
      else this.send([0x80 | this.setup.channel, this.setup.low + this.held, 0]);
    }
    this.held = pipe;
    if (pipe == null) return;
    if (this.ears === this.practice) this.ears.play(pipe);
    else this.send([0x90 | this.setup.channel, this.setup.low + pipe, 100]);
  }

  hear() {
    const { samples, rate } = this.ears.hear();
    return spectrum(samples, rate);
  }

  read(pipe) {
    return measure(this.hear(), hzOf(this.setup.low + pipe), this.room)?.cents ?? null;
  }

  // Learns what the room sounds like by itself, so that it isn't taken for a pipe.
  async hearRoom() {
    this.hold(null);
    await this.wait(this.ears.window + 500);
    const room = this.hear().size;
    for (let i = 0; i < 3; i++) {
      await this.wait(BLINK * 2);
      this.hear().size.forEach((x, at) => { if (x > room[at]) room[at] = x; });
    }
    this.room = room;
  }

  // Plays a pipe and returns its cents against A = 440, or null if it's not heard.
  async sample(pipe) {
    this.hold(pipe);
    await this.wait(SPEAK + this.ears.window);
    const got = [];
    for (let i = 0; i < 14; i++) {
      const cents = this.read(pipe);
      if (cents !== null) got.push(cents);
      const last = got.slice(-5);
      if (last.length === 5 && Math.max(...last) - Math.min(...last) < 1) break;
      if (i > 5 && !got.length) break;
      await this.wait(BLINK);
    }
    this.hold(null);
    await this.wait(200);
    return got.length >= 3 ? median(got.slice(-7)) : null;
  }

  get kind() { return this.practising ? 'practice' : 'real'; }
  // What counts as in tune, in cents against A = 440.
  get target() { return $('tuneTo').value === '440' ? 0 : this.pitch[this.kind]?.cents ?? 0; }

  async findPitch() {
    const known = this.pitch[this.kind];
    if ($('tuneTo').value === '440' || (known && Date.now() - known.at < FRESH)) return true;
    const got = [];
    for (const pipe of SAMPLE) {
      $('dialHint').textContent = `Hearing how the whole organ is tuned: ${got.length + 1} of ${SAMPLE.length}`;
      got.push(await this.sample(pipe));
    }
    const heard = got.filter((c) => c !== null);
    if (heard.length < 3) return false;
    this.pitch[this.kind] = { cents: median(heard), at: Date.now() };
    return true;
  }

  // ---- Tuning one pipe ----

  startDial(title) {
    $('tunerTitle').textContent = title;
    this.recent = [];
    this.drawDial(null, 'Listening to the room. Please be quiet for a moment.');
    $('dialNote').textContent = '';
    this.show('tuneDial');
  }

  tune(list = null) {
    this.list = list;
    this.pipe = list ? list[0] : this.pipe ?? 24;
    return this.begin(async () => {
      this.startDial(this.practising ? 'Tune one pipe (practice)' : 'Tune one pipe');
      $('pipeControls').hidden = true;
      $('practicePipe').hidden = true;
      $('listenA').hidden = true;
      $('dialPitch').textContent = '';
      await this.hearRoom();
      if (!await this.findPitch()) {
        this.stop();
        return this.home('I couldn’t hear the pipes. Check that the organ is on, move the computer closer, and try again.');
      }
      $('dialPitch').textContent = $('tuneTo').value === '440' ? 'Tuning to A = 440' : `Tuning to match the organ, A = ${aFor(this.target)}`;
      $('pipeControls').hidden = false;
      $('practicePipe').hidden = !this.practising;
      this.goTo(this.pipe);
      for (;;) {
        await this.wait(BLINK);
        this.watch();
      }
    });
  }

  goTo(pipe) {
    this.pipe = pipe;
    this.hold(pipe);
    this.recent = [];
    this.steadySince = null;
    this.done = false;
    this.readFrom = performance.now() + SPEAK + this.ears.window;
    $('dialNote').textContent = `${noteName(this.setup.low + pipe)}, pipe ${pipe + 1}`;
    $('pipePick').replaceChildren(...Array.from({ length: this.count }, (_, i) =>
      new Option(`Pipe ${i + 1}, ${noteName(this.setup.low + i)}${this.marks[i] ? ` (${this.marks[i] === 'tune' ? 'out of tune' : 'silent'})` : ''}`, i, false, i === pipe)));
    $('pipeDown').disabled = !this.beside(-1);
    $('pipeUp').disabled = !this.beside(1);
    if (this.practising) $('collar').value = this.practice.cents[pipe];
    this.drawDial(null, 'Listening…');
  }

  // The next pipe to tune in either direction, as [pipe], or null at the end.
  beside(way) {
    if (!this.list) {
      const next = this.pipe + way;
      return next >= 0 && next < this.count ? [next] : null;
    }
    const next = this.list[this.list.indexOf(this.pipe) + way];
    return next === undefined ? null : [next];
  }

  step(way) {
    const next = this.beside(way);
    if (next) this.goTo(next[0]);
  }

  watch() {
    if (performance.now() < this.readFrom) return;
    this.recent = [...this.recent, this.read(this.pipe)].slice(-5);
    const heard = this.recent.filter((c) => c !== null);
    if (heard.length < 3) {
      this.steadySince = null;
      if (this.recent.length === 5) this.drawDial(null, 'I can’t hear this pipe. Move the computer closer, or go on to the next one.');
      return;
    }
    const cents = median(heard) - this.target;
    const good = Math.abs(cents) <= IN_TUNE;
    if (!good) { this.steadySince = null; this.done = false; }
    else this.steadySince ??= performance.now();
    if (good && !this.done && performance.now() - this.steadySince > STEADY) {
      this.done = true;
      if (this.marks[this.pipe] === 'tune') this.mark(this.pipe, '');
      if ($('autoNext').checked) {
        if (this.beside(1)) return this.step(1);
        return this.drawDial(cents, this.list ? 'In tune. That was the last pipe on the list.' : 'In tune. That was the last pipe.');
      }
    }
    if (this.done && $('autoNext').checked) return this.drawDial(cents);
    this.drawDial(cents, good
      ? this.done ? 'In tune. Go on to the next pipe.' : 'In tune. Hold it there…'
      : this.practising
        ? cents < 0 ? 'Flat. Slide the brass collar down to shorten the pipe.' : 'Sharp. Slide the brass collar up to lengthen the pipe.'
        : cents < 0 ? 'Flat. Make the pipe a little shorter: collar down, or stopper in.' : 'Sharp. Make the pipe a little longer: collar up, or stopper out.');
  }

  drawDial(cents, hint) {
    const good = cents !== null && Math.abs(cents) <= IN_TUNE;
    $('dial').classList.toggle('good', good);
    $('dial').classList.toggle('idle', cents === null);
    // Small errors move the needle most, where it matters.
    const turn = cents === null ? -78 : Math.sign(cents) * 70 * Math.min(1, Math.abs(cents) / 50) ** 0.6;
    $('needle').style.transform = `rotate(${turn}deg)`;
    $('dialCents').textContent = cents === null ? '' : good ? 'In tune' : `${Math.abs(cents).toFixed(0)} ${cents < 0 ? 'flat' : 'sharp'}`;
    if (hint !== undefined && $('dialHint').textContent !== hint) $('dialHint').textContent = hint;
  }

  // ---- Listening only, on a phone beside the pipe ----

  listen() {
    return this.begin(async () => {
      this.startDial('Just listen');
      $('pipeControls').hidden = true;
      $('practicePipe').hidden = true;
      $('listenA').hidden = false;
      $('dialPitch').textContent = '';
      for (;;) {
        await this.wait(BLINK);
        const a4 = Math.min(480, Math.max(400, Number($('listenPitch').value) || 440));
        const got = identify(this.hear(), a4);
        this.recent = [...this.recent, got].slice(-5);
        const name = got && got.note % 12;
        const same = this.recent.filter((r) => r && r.note % 12 === name);
        if (same.length < 3) {
          if (this.recent.every((r) => !r)) { $('dialNote').textContent = ''; this.drawDial(null, 'Hold a pipe on, and its note will show here.'); }
          continue;
        }
        const cents = median(same.map((r) => r.cents));
        $('dialNote').textContent = NAMES[name];
        this.drawDial(cents, Math.abs(cents) <= IN_TUNE ? 'In tune.' : cents < 0 ? 'Flat. Make the pipe a little shorter.' : 'Sharp. Make the pipe a little longer.');
      }
    }, new Microphone());
  }

  // ---- Checking every pipe ----

  check() {
    return this.begin(async () => {
      const { practising } = this;
      $('tunerTitle').textContent = practising ? 'Check all pipes (practice)' : 'Check all pipes';
      $('checkNow').textContent = 'Listening to the room. Please be quiet for a moment.';
      $('checkBar').value = 0;
      $('checkChart').replaceChildren();
      this.show('tuneCheck');
      await this.hearRoom();
      const heard = [];
      const against = () => {
        const some = heard.filter((c) => c !== null);
        return $('tuneTo').value === '440' || !some.length ? 0 : median(some);
      };
      const makeReport = () => {
        const base = against();
        return {
          at: Date.now(), practice: practising, low: this.setup.low, to: $('tuneTo').value,
          organ: heard.some((c) => c !== null) ? median(heard.filter((c) => c !== null)) : null,
          // Pipes still to come are left undefined.
          cents: Array.from({ length: this.count }, (_, i) => (heard[i] == null ? heard[i] : heard[i] - base)),
        };
      };
      for (let pipe = 0; pipe < this.count; pipe++) {
        $('checkNow').textContent = `Pipe ${pipe + 1} of ${this.count}, ${noteName(this.setup.low + pipe)}`;
        heard.push(await this.sample(pipe));
        $('checkBar').value = pipe + 1;
        if (heard.length > 4) drawReport($('checkChart'), makeReport());
        if (heard.length === 12 && heard.every((c) => c === null)) break;
      }
      this.stop();
      const report = makeReport();
      if (report.cents.filter((c) => c !== null).length < 5) {
        return this.home('I couldn’t hear the pipes. Check that the organ is on, move the computer closer, and try again.');
      }
      this.pitch[this.kind] = { cents: report.organ, at: Date.now() };
      report.cents.forEach((c, pipe) => {
        if (c === null) return;
        if (Math.abs(c) > OUT) this.mark(pipe, 'tune');
        else if (this.marks[pipe]) this.mark(pipe, '');
      });
      localStorage.setItem(practising ? REPORTS.lastPractice : REPORTS.lastReal, JSON.stringify(report));
      this.report = report;
      this.showReport();
    });
  }

  showReport() {
    const { report } = this;
    const { out, missed } = sortPipes(report);
    const name = (i) => `Pipe ${i + 1}, ${noteName(report.low + i)}`;
    $('tunerTitle').textContent = report.practice ? 'Tuning report (practice)' : 'Tuning report';
    $('reportDate').textContent = whenOf(report);
    $('reportSummary').textContent = summaryOf(report);
    $('reportPitch').textContent = report.to === '440'
      ? `Measured against A = 440. The organ as a whole plays at A = ${aFor(report.organ)}.`
      : `The organ as a whole plays at A = ${aFor(report.organ)}, and each pipe is compared with that. Pipes go sharp together as the room warms up, so that number changes with the weather.`;
    drawReport($('reportChart'), report);

    const row = (...cells) => {
      const tr = document.createElement('tr');
      tr.append(...cells.map((c) => { const td = document.createElement('td'); td.append(c); return td; }));
      return tr;
    };
    $('reportOut').replaceChildren(...[...out].sort((a, b) => Math.abs(report.cents[b]) - Math.abs(report.cents[a]))
      .map((i) => row(name(i), wordsFor(report.cents[i]))));
    $('reportAll').replaceChildren(...report.cents.map((c, i) => row(name(i), wordsFor(c))));
    $('reportMissed').replaceChildren(...missed.map((i) => {
      const li = document.createElement('li');
      const button = (text, onclick) => {
        const b = document.createElement('button');
        Object.assign(b, { type: 'button', className: 'button', textContent: text, onclick });
        return b;
      };
      const silent = button(this.marks[i] === 'silent' ? 'Marked silent' : 'It’s silent', () => {
        this.mark(i, 'silent');
        silent.textContent = 'Marked silent';
        silent.disabled = true;
      });
      silent.disabled = this.marks[i] === 'silent';
      li.append(`${name(i)} `, button('Play it', () => this.playOnce(i)), ' ', silent);
      return li;
    }));
    $('outPart').hidden = !out.length;
    $('missedPart').hidden = !missed.length;
    // Buttons that act on pipes only make sense for the organ the report is about.
    // The practice organ is a new one each time the app starts.
    const same = report.practice === this.practising && report.low === this.setup.low
      && (!report.practice || report.at > this.practiceSince);
    $('tuneThese').hidden = !out.length || !same;
    $('reportMissed').querySelectorAll('button').forEach((b) => { b.hidden = !same; });
    this.show('tuneReport');
  }

  // Sounds a pipe that wasn't heard, for him to listen to.
  async playOnce(pipe) {
    this.stop();
    const run = ++this.run;
    this.ears = this.practising ? this.practice : null;
    if (this.ears) await this.ears.open();
    if (run !== this.run) return;
    this.hold(pipe);
    setTimeout(() => { if (run === this.run) this.stop(); }, 2000);
  }
}
