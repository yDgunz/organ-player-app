import { parseMidi, NotMidiError } from './midi.js';
import { Player } from './player.js';
import { Organ } from './organ.js';
import { Pipes } from './pipes.js';
import { assignChannels } from './notes.js';
import {
  allSongs, saveSong, removeSong, titleFrom,
  starterSongs, setStarterSpeed, hideStarter, showAllStarters, songData,
} from './library.js';

const $ = (id) => document.getElementById(id);
const GAP_BETWEEN_SONGS = 3000;
const MINE = 'My songs';
const GROUPS = [MINE, 'Hymns', 'Christmas', 'Classical'];
const PARTS = [
  { name: 'Main keyboard', notes: [60, 64, 67] },
  { name: 'Second keyboard', notes: [60, 64, 67] },
  { name: 'Pedals', notes: [36, 40, 43] },
];

let songs = [];
let group = null; // null shows every group
let current = null;
let latestPick = 0;
let channels = JSON.parse(localStorage.getItem('organ-channels') || '[0,1,2]');
let nextTimer = null;
let dragging = false;
let wakeLock = null;

const organ = new Organ(onOrganChange);
const player = new Player({
  send: organ.send,
  onEnd: songEnded,
  onStall: () => {
    toast('Paused, because the computer went to sleep.');
    render();
  },
});
const pipes = new Pipes($('pipes'));
const ticker = new Worker('ticker.js');
ticker.onmessage = () => {
  player.tick();
  if (!document.hidden) renderPosition();
};

// ---- Playing ----

// Resolves to false if the song couldn't be opened, or another was picked meanwhile.
async function select(song) {
  cancelNext();
  const pick = ++latestPick;
  player.pause();
  try {
    const parsed = parseMidi(await songData(song));
    if (pick !== latestPick) return false;
    player.load(song.starter ? assignChannels(parsed, channels) : parsed);
  } catch (e) {
    console.error(e);
    toast(`“${song.title}” couldn’t be opened.`);
    return false;
  }
  current = song;
  player.setSpeed(song.speed || 1);
  return true;
}

async function playSong(song) {
  if (!song) return;
  if (!organ.port) organ.speaker.wake(); // must happen during the click itself
  if (await select(song)) play();
  render();
  $('songs').querySelector('.current')?.scrollIntoView({ block: 'nearest' });
}

function play() {
  cancelNext();
  if (!organ.port) organ.speaker.wake();
  player.play();
  render();
}

function stop() {
  latestPick++;
  cancelNext();
  player.stop();
  render();
}

const playOrPause = () => {
  if (!current) return;
  if (nextTimer) return stop();
  if (player.playing) player.pause();
  else return play();
  render();
};

// The next song in the list as it's shown on screen.
const following = () => {
  const list = shownSongs();
  return list[list.indexOf(current) + 1] || null;
};

async function songEnded() {
  render();
  const next = $('keepGoing').checked && following();
  if (next && await select(next)) {
    nextTimer = setTimeout(play, GAP_BETWEEN_SONGS);
    render();
  }
}

function cancelNext() {
  clearTimeout(nextTimer);
  nextTimer = null;
}

function changeSpeed(step) {
  if (!current) return;
  const percent = Math.round((current.speed || 1) * 100) + step;
  current.speed = Math.min(150, Math.max(50, percent)) / 100;
  player.setSpeed(current.speed);
  if (current.starter) setStarterSpeed(current);
  else saveSong(current);
  render();
}

// ---- The organ ----

function onOrganChange(before, after) {
  // Whichever way the sound was going, don't carry on somewhere else mid-song.
  if (before?.id !== after?.id && (player.playing || nextTimer)) {
    cancelNext();
    player.pause();
    toast(after ? 'The organ is connected. Press Play to go on.' : 'The organ was unplugged, so the song is paused.');
  }
  render();
}

function renderOrgan() {
  const { port, access, problem } = organ;
  document.body.classList.toggle('ready', !!port);
  $('statusText').textContent = port
    ? 'Organ connected'
    : access ? 'Organ not found. Playing through this computer.' : 'Connect to the organ';
  $('organHelp').textContent = port
    ? 'If the organ stays quiet, check that it’s switched on with a stop pulled, then play the test notes.'
    : problem === 'unsupported'
      ? 'This browser can’t talk to an organ. Open this app in Chrome.'
      : problem === 'denied'
        ? 'Chrome isn’t allowed to use the organ. Click the icon beside the web address, allow MIDI devices, then press Connect again.'
        : access
          ? 'Plug the organ’s USB cable into the computer. It’ll be found by itself.'
          : 'Plug in the organ’s USB cable, press Connect, then choose Allow when Chrome asks.';
  $('connect').hidden = !!access || problem === 'unsupported';
  $('portRow').hidden = organ.ports.length < 2;
  $('port').replaceChildren(...organ.ports.map((p) => new Option(p.name, p.id, false, p.id === port?.id)));
}

function playTestNotes(channel = channels[0], notes = [60, 62, 64, 65, 67]) {
  cancelNext();
  player.pause();
  organ.speaker.wake();
  const start = Math.max(performance.now() + 50, player.lastSent + 5);
  notes.forEach((note, i) => {
    organ.send([0x90 | channel, note, 100], start + i * 400);
    organ.send([0x80 | channel, note, 0], start + i * 400 + 360);
  });
  player.lastSent = start + notes.length * 400;
  render();
}

function silenceStuckNote() {
  cancelNext();
  player.silenceEverything();
  render();
}

function openOrganDialog(matching = false) {
  renderOrgan();
  $('match').open = matching;
  $('organDialog').showModal();
  if (matching) $('match').scrollIntoView();
}

function buildParts() {
  $('parts').replaceChildren(...PARTS.map(({ name, notes }, i) => {
    const row = document.createElement('div');
    const label = document.createElement('label');
    const choice = document.createElement('select');
    const tryIt = document.createElement('button');
    row.className = 'part';
    label.textContent = name;
    label.htmlFor = choice.id = `part${i}`;
    choice.append(...Array.from({ length: 16 }, (_, c) => new Option(`Channel ${c + 1}`, c, false, c === channels[i])));
    choice.onchange = async () => {
      channels[i] = Number(choice.value);
      localStorage.setItem('organ-channels', JSON.stringify(channels));
      if (current?.starter) await select(current); // pick up the change
      render();
    };
    tryIt.type = 'button';
    tryIt.className = 'button';
    tryIt.textContent = 'Try it';
    tryIt.setAttribute('aria-label', `Try the ${name.toLowerCase()}`);
    tryIt.onclick = () => playTestNotes(channels[i], notes);
    row.append(label, choice, tryIt);
    return row;
  }));
}

// ---- The song list ----

async function addFiles(files) {
  let added = 0;
  let last = null;
  const refused = [];
  for (const file of files) {
    try {
      const data = await file.arrayBuffer();
      const { duration } = parseMidi(data);
      const old = songs.find((s) => !s.starter && s.name === file.name);
      const song = { name: file.name, title: titleFrom(file.name), group: MINE, data, duration, speed: old?.speed || 1 };
      await saveSong(song);
      if (old) Object.assign(old, song);
      else songs.push(song);
      last = old || song;
      added++;
    } catch (e) {
      if (!(e instanceof NotMidiError)) console.error(e);
      refused.push(file.name);
    }
  }
  sortSongs();
  $('search').value = '';
  if (added) group = MINE;
  render();
  if (added) navigator.storage?.persist?.();
  const parts = [];
  if (added) parts.push(`Added ${added} ${added === 1 ? 'song' : 'songs'}.`);
  if (refused.length) {
    parts.push(`${refused.length === 1 ? `“${refused[0]}” isn’t` : `${refused.length} files aren’t`} in MIDI format. If they came from Anvil Studio, save them there as MIDI (.mid) files first.`);
  }
  if (parts.length) toast(parts.join(' '), refused.length ? 12000 : 5000);
  return last;
}

const sortSongs = () =>
  songs.sort((a, b) => GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group)
    || a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: 'base' }));

async function remove(song) {
  if (song === current) {
    stop();
    current = null;
    player.song = null;
  }
  songs = songs.filter((s) => s !== song);
  if (song.starter) hideStarter(song, true);
  else await removeSong(song.name);
  render();
  toast(`Removed “${song.title}”.`, 10000, async () => {
    songs.push(song);
    sortSongs();
    if (song.starter) hideStarter(song, false);
    else await saveSong(song);
    render();
  });
}

async function bringBackStarters() {
  showAllStarters();
  const missing = (await starterSongs()).filter((s) => !songs.some((o) => o.name === s.name));
  songs.push(...missing);
  sortSongs();
  group = null;
  render();
  $('helpDialog').close();
  toast(missing.length ? `Brought back ${missing.length} ${missing.length === 1 ? 'song' : 'songs'}.` : 'All the starter songs are already here.');
}

function shownSongs() {
  const query = $('search').value.trim().toLowerCase();
  return songs.filter((s) => (!group || s.group === group)
    && `${s.title} ${s.by || ''}`.toLowerCase().replaceAll('’', "'").includes(query.replaceAll('’', "'")));
}

const make = (tag, className, text) => {
  const e = document.createElement(tag);
  e.className = className;
  e.textContent = text;
  return e;
};

function renderSongs() {
  const present = GROUPS.filter((g) => songs.some((s) => s.group === g));
  if (group && !present.includes(group)) group = null;
  $('groups').replaceChildren(...[null, ...present].map((g) => {
    const button = make('button', '', g || 'All');
    button.type = 'button';
    button.setAttribute('aria-pressed', g === group);
    button.onclick = () => {
      group = g;
      render();
      document.querySelector('main').scrollTop = 0;
    };
    return button;
  }));

  const shown = shownSongs();
  $('noMatch').hidden = shown.length > 0;
  $('songs').replaceChildren(...present.flatMap((g) => {
    const members = shown.filter((s) => s.group === g);
    if (!members.length) return [];
    const list = document.createElement('ul');
    list.append(...members.map(songRow));
    return group ? [list] : [make('h2', '', g), list];
  }));
}

function songRow(song) {
  const li = document.createElement('li');
  const pick = make('button', 'pick', '');
  pick.append(
    make('span', 'name', song.title),
    make('span', 'by', song.by || ''),
    make('span', 'time', clock(song.duration / (song.speed || 1))),
  );
  pick.onclick = () => playSong(song);
  li.append(pick);
  if (song === current) {
    li.className = 'current';
    pick.setAttribute('aria-current', 'true');
    const del = make('button', 'remove', 'Remove');
    del.setAttribute('aria-label', `Remove ${song.title}`);
    del.onclick = () => remove(song);
    li.append(del);
  }
  return li;
}

// ---- Screen ----

const clock = (ms) => {
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

function renderPosition() {
  const duration = player.song?.duration || 0;
  const speed = current?.speed || 1;
  if (!dragging) $('seek').value = duration ? (player.position / duration) * 1000 : 0;
  $('elapsed').textContent = clock((($('seek').value / 1000) * duration) / speed);
  $('total').textContent = clock(duration / speed);
  pipes.show([...player.sounding.values()].map(([, note]) => note));
}

function render() {
  $('title').textContent = current ? (nextTimer ? `Up next: ${current.title}` : current.title) : 'Pick a song';
  $('by').textContent = current ? current.by || '' : 'Click any song in the list to hear it.';
  document.body.classList.toggle('playing', player.playing);
  $('play').textContent = player.playing || nextTimer ? 'Pause' : 'Play';
  for (const id of ['play', 'stop', 'seek', 'slower', 'faster']) $(id).disabled = !current;
  $('next').disabled = !following();
  $('speed').textContent = `${Math.round((current?.speed || 1) * 100)}%`;
  renderSongsKeepingFocus();
  renderPosition();
  renderOrgan();
  ticker.postMessage(player.playing);
  keepAwake(player.playing || !!nextTimer);
}

function renderSongsKeepingFocus() {
  const buttons = () => [...document.querySelectorAll('#groups button, #songs .pick')];
  const focused = buttons().indexOf(document.activeElement);
  renderSongs();
  if (focused >= 0) buttons()[focused]?.focus({ preventScroll: true });
}

// Stop the screen (and with it the Chromebook) going to sleep during a song.
async function keepAwake(on) {
  if (!on) {
    wakeLock?.release();
    wakeLock = null;
  } else if (!wakeLock && !document.hidden && navigator.wakeLock) {
    try {
      const lock = await navigator.wakeLock.request('screen');
      lock.onrelease = () => { if (wakeLock === lock) wakeLock = null; };
      if (player.playing || nextTimer) wakeLock = lock;
      else lock.release();
    } catch { /* low battery: play on without it */ }
  }
}

let toastTimer;
function toast(text, ms = 6000, undo) {
  clearTimeout(toastTimer);
  $('toastText').textContent = text;
  $('undo').hidden = !undo;
  $('undo').onclick = () => { $('toast').hidden = true; undo(); };
  $('toast').hidden = false;
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, ms);
}

// ---- Controls ----

$('add').onclick = () => $('files').click();
$('files').onchange = async (e) => {
  await addFiles([...e.target.files]);
  e.target.value = '';
};
$('search').oninput = render;
$('play').onclick = playOrPause;
$('stop').onclick = stop;
$('next').onclick = () => playSong(following());
$('slower').onclick = () => changeSpeed(-5);
$('faster').onclick = () => changeSpeed(5);
$('seek').oninput = () => { dragging = true; renderPosition(); };
$('seek').onchange = () => {
  dragging = false;
  cancelNext();
  player.seek(($('seek').value / 1000) * player.song.duration);
  render();
};
$('keepGoing').checked = localStorage.getItem('keep-going') === 'yes';
$('keepGoing').onchange = (e) => localStorage.setItem('keep-going', e.target.checked ? 'yes' : 'no');

$('status').onclick = () => openOrganDialog();
$('help').onclick = () => $('helpDialog').showModal();
const helpActions = {
  test: () => playTestNotes(),
  panic: silenceStuckNote,
  match: () => { $('helpDialog').close(); openOrganDialog(true); },
  restore: bringBackStarters,
};
for (const button of document.querySelectorAll('[data-do]')) button.onclick = helpActions[button.dataset.do];
$('connect').onclick = () => organ.connect();
$('port').onchange = (e) => organ.use(e.target.value);
$('test').onclick = () => playTestNotes();
$('panic').onclick = silenceStuckNote;

addEventListener('keydown', (e) => {
  if (document.querySelector('dialog[open]') || e.target.matches('input[type=search], input[type=checkbox]')) return;
  if (e.key === ' ') {
    e.preventDefault(); // space always means play/pause, whatever has focus
    if (!e.repeat) playOrPause();
  } else if (e.key === 'Escape') stop();
});
addEventListener('keyup', (e) => {
  // Buttons act on space's key-up, which would press them as well.
  if (e.key === ' ' && e.target.matches('button') && !document.querySelector('dialog[open]')) e.preventDefault();
});

addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => { e.preventDefault(); addFiles([...e.dataTransfer.files]); });

// Never leave pipes sounding when the window closes.
addEventListener('pagehide', () => { cancelNext(); player.pause(); });
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) keepAwake(player.playing || !!nextTimer);
});

// ---- Start ----

buildParts();
songs = (await allSongs()).map((s) => ({ ...s, group: MINE }));
render();
try {
  songs.push(...await starterSongs());
} catch (e) {
  console.error(e); // first visit with no internet: his own songs still work
}
sortSongs();
render();
if (await organ.alreadyAllowed()) await organ.connect();

// Opening a .mid file from the Chromebook's Files app
globalThis.launchQueue?.setConsumer(async ({ files }) => {
  if (!files?.length) return;
  const song = await addFiles(await Promise.all(files.map((f) => f.getFile())));
  if (song && await select(song)) render();
});

navigator.serviceWorker?.register('sw.js');
