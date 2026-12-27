import { parseMidi, NotMidiError } from './midi.js';
import { Recorder } from './recorder.js';
import { makeBackup, readBackup, restoreLists } from './backup.js';
import { Player } from './player.js';
import { Organ } from './organ.js';
import { Pipes } from './pipes.js';
import { Keyboard, NAMES, noteName } from './keyboard.js';
import { Tuner } from './tuner.js';
import { fitToOrgan, adjustToOrgan, outOfRange, PIPES } from './notes.js';
import {
  allSongs, saveSong, removeSong, titleFrom,
  starterSongs, setStarterSpeed, hideStarter, showAllStarters, songData,
} from './library.js';
import {
  played, recentNames, playlists, playlist, createPlaylist, renamePlaylist,
  deletePlaylist, putInPlaylist, swapInPlaylist,
} from './lists.js';

const $ = (id) => document.getElementById(id);
const GAP_BETWEEN_SONGS = 3000;
// Apple's browsers can't reach MIDI devices, and iPads call themselves Macs.
const APPLE_TOUCH = /iPhone|iPad/.test(navigator.userAgent) || (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1);
const DEVICE = /iPhone/.test(navigator.userAgent) ? 'iPhone' : APPLE_TOUCH ? 'iPad' : 'computer';
const MINE = 'My songs';
const ROLLS = 'Band organ'; // songs from paper rolls, which come in a file of their own
const GROUPS = [MINE, 'Calliope', ROLLS, 'Hymns', 'Christmas', 'Classical'];

let songs = [];
// What the list shows: { kind: 'all' | 'group' | 'recent' | 'playlists' | 'playlist' },
// with the group's name, the playlist's id, or the names of the recent songs.
const ALL = { kind: 'all' };
let view = ALL;
let editing = false; // the open playlist
let current = null;
let source = null; // the view the current song was picked from; Next follows it
let latestPick = 0;

// How this organ is wired: the MIDI channel it listens on (0-15), its lowest
// note, and whether to rearrange the owner's own songs to fit as well.
const setup = {
  channel: 0, low: 36, fitMine: false,
  ...JSON.parse(localStorage.getItem('organ-setup') || '{}'),
};
// Pipes that need attention, counted from 0 at the lowest: { 24: 'silent', 30: 'tune' }
const pipeNotes = JSON.parse(localStorage.getItem('pipe-notes') || '{}');
const silentPipes = () => Object.keys(pipeNotes).filter((i) => pipeNotes[i] === 'silent').map((i) => setup.low + Number(i));
const isFitted = (song) => !!(song.starter || song.fit || setup.fitMine);
function arrange(song, parsed) {
  const organ = { ...setup, silent: silentPipes() };
  return isFitted(song) ? fitToOrgan(parsed, organ) : song.adjust ? adjustToOrgan(parsed, organ) : parsed;
}
let nextTimer = null;
let dragging = false;
let wakeLock = null;

const organ = new Organ(onOrganChange);
const player = new Player({
  send: organ.send,
  onEnd: songEnded,
  onStall: (gap) => {
    // A short nap needn't end a nonstop session, but opening the lid next morning
    // shouldn't set the organ off.
    if ($('nonstop').checked && gap < 60000) return play();
    toast(`Paused, because the ${DEVICE} went to sleep. Press Play to carry on.`, 60000);
    render();
  },
});
const pipes = new Pipes($('pipes'));
// What each key plays: its name, and the steps above the key.
const CHORDS = {
  note: ['', [0]],
  major: ['major', [0, 4, 7]],
  minor: ['minor', [0, 3, 7]],
  seventh: ['seventh', [0, 4, 7, 10]],
};
const chordChoice = () => CHORDS[document.querySelector('input[name=chord]:checked').value];
const recorder = new Recorder();
let lastPipe = null; // the note last played by itself
const sendKey = (data) => {
  organ.send(data, performance.now());
  recorder.hear(data);
  renderPosition();
};
const keyboard = new Keyboard($('keys'), {
  onPress: (note) => sendKey([0x90 | setup.channel, note, 100]),
  onRelease: (note) => sendKey([0x80 | setup.channel, note, 0]),
  onPlay: (root, notes) => {
    const [name] = chordChoice();
    $('keyName').textContent = notes.length > 1
      ? `${NAMES[root % 12]} ${name}: ${notes.map(noteName).join(', ')}`
      : `${noteName(root)}, pipe ${root - setup.low + 1} of ${PIPES}`;
    lastPipe = notes.length > 1 ? null : root;
    renderPipeNotes();
  },
  latched: () => $('latch').checked,
  chord: () => chordChoice()[1],
});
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
    player.load(arrange(song, parsed));
  } catch (e) {
    console.error(e);
    toast(`“${song.title}” couldn’t be opened.`);
    return false;
  }
  current = song;
  player.setSpeed(song.speed || 1);
  return true;
}

async function playSong(song, from = view) {
  if (!song) return;
  source = from;
  if (!organ.port) organ.speaker.wake(); // must happen during the click itself
  if (await select(song)) play();
  render();
  showCurrent();
  if (song === current) offerToAdjust(song);
}

function showCurrent() {
  $('songs').querySelector('.current')?.scrollIntoView({ block: 'nearest' });
}

function play() {
  cancelNext();
  if (!organ.port) organ.speaker.wake();
  player.play();
  played(current.name);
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

// ---- Songs with notes the organ has no pipe for ----

// null when there are none, or the song is rearranged to fit in any case.
function misfits(song) {
  if (isFitted(song)) return null;
  const count = outOfRange(parseMidi(song.data), setup.low);
  return count.tooLow + count.tooHigh ? count : null;
}

function misfitWords({ total, tooLow, tooHigh }) {
  const n = tooLow + tooHigh;
  const which = tooLow && tooHigh ? 'too low or too high' : tooLow ? 'too low' : 'too high';
  return `${n} of its ${total} notes ${n === 1 ? 'is' : 'are'} ${which}`;
}

// song.adjust: true to adjust it, false to leave it, undefined until he's chosen.
async function setAdjust(song, on) {
  song.adjust = on;
  await saveSong(song);
  if (song !== current) return;
  // Carry on from the same place with the new notes.
  const wasPlaying = player.playing || !!nextTimer;
  const { position } = player;
  if (!await select(song)) return;
  player.seek(position);
  if (wasPlaying) play();
  else render();
}

const offered = new Set(); // asked about since the app was opened
function offerToAdjust(song) {
  if (song.adjust !== undefined || offered.has(song.name) || document.querySelector('dialog[open]')) return;
  const count = misfits(song);
  if (!count) return;
  offered.add(song.name);
  toast(`“${song.title}” doesn’t quite fit the organ: ${misfitWords(count)}.`, 20000, async () => {
    await setAdjust(song, true);
    toast('Adjusted to fit. To undo it, press Change beside the song.');
  }, 'Adjust');
}

// Asks about songs that have just been added.
function askToAdjust(found) {
  $('fitTitle').textContent = found.length === 1 ? 'This song doesn’t quite fit the organ' : `${found.length} songs don’t quite fit the organ`;
  $('fitRange').textContent = `The organ has 49 pipes, from ${noteName(setup.low)} to ${noteName(setup.low + PIPES - 1)}. Notes outside that make no sound.`;
  const boxes = found.map(([song, count]) => {
    const label = make('label', 'tick', '');
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = true;
    const words = make('span', '', '');
    words.append(make('b', '', song.title), make('span', 'quiet', misfitWords(count)));
    if (found.length > 1) label.append(box);
    label.append(words);
    $('fitGo').disabled = false;
    box.onchange = () => { $('fitGo').disabled = !boxes.some(([, b]) => b.checked); };
    return [song, box, label];
  });
  $('fitSongs').replaceChildren(...boxes.map(([, , label]) => label));
  $('fitGo').textContent = found.length === 1 ? 'Adjust it to fit' : 'Adjust the ticked songs';
  $('fitLeave').textContent = found.length === 1 ? 'Leave it as it is' : 'Leave them as they are';
  const choose = async (adjust) => {
    $('fitDialog').close();
    for (const [song, box] of boxes) await setAdjust(song, adjust && box.checked);
    const n = boxes.filter(([song]) => song.adjust).length;
    if (n) toast(n === 1 && found.length === 1 ? 'Adjusted to fit the organ.' : `Adjusted ${n} ${n === 1 ? 'song' : 'songs'} to fit the organ.`);
  };
  $('fitGo').onclick = () => choose(true);
  $('fitLeave').onclick = () => choose(false);
  $('fitDialog').showModal();
}

// The next song in the list the current one was picked from. Playing nonstop,
// the list starts over when it runs out.
const following = (song = current) => {
  if (!song) return songsIn(view)[0] || null;
  const list = songsIn(source || view);
  const at = list.indexOf(song);
  return (at >= 0 && list[at + 1]) || ($('nonstop').checked && list[0]) || null;
};

function shuffled(names) {
  const mixed = [...names];
  for (let i = mixed.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [mixed[i], mixed[j]] = [mixed[j], mixed[i]];
  }
  return mixed;
}

// The same, but a shuffled list is mixed afresh each time round.
function advance(song = current) {
  if (song && source?.shuffled && songsIn(source).at(-1) === song && $('nonstop').checked) {
    const [first, ...rest] = shuffled(source.names);
    // Not the song that has just been played again.
    source = { ...source, names: first === song.name ? [...rest, first] : [first, ...rest] };
  }
  return following(song);
}

async function songEnded() {
  render();
  if (!$('nonstop').checked) return;
  let song = current;
  // A song that won't open is passed over, so one bad file doesn't end the music.
  for (let tries = songsIn(source || view).length; tries > 0; tries--) {
    song = advance(song);
    if (!song) return;
    const pick = latestPick + 1;
    if (await select(song)) {
      nextTimer = setTimeout(play, GAP_BETWEEN_SONGS);
      return render();
    }
    if (latestPick !== pick) return; // something else was chosen meanwhile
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
  if (before?.id !== after?.id) {
    stopSweep();
    keyboard.releaseAll();
    if (tuner.active && !tuner.practising) {
      tuner.stop();
      tuner.home(after ? 'The organ is connected. You can start again.' : 'The organ was unplugged.');
    }
  }
  render();
}

function renderOrgan() {
  const { port, access, problem } = organ;
  document.body.classList.toggle('ready', !!port);
  $('statusText').textContent = port
    ? 'Organ connected'
    : APPLE_TOUCH && problem === 'unsupported' ? `Playing through this ${DEVICE}`
      : access ? 'Organ not found. Playing through this computer.' : 'Connect to the organ';
  $('status').title = $('statusText').textContent; // on a phone only the lamp shows
  $('organHelp').textContent = port
    ? 'If the organ stays quiet, check that it’s switched on, then play the test notes.'
    : problem === 'unsupported'
      ? APPLE_TOUCH
        ? `An ${DEVICE} can’t connect to the organ, because Apple’s browsers don’t allow it. The music plays through the ${DEVICE} instead. To play the organ, open this app in Chrome on the Chromebook.`
        : 'This browser can’t talk to an organ. Open this app in Chrome.'
      : problem === 'denied'
        ? 'Chrome isn’t allowed to use the organ. Click the icon beside the web address, allow MIDI devices, then press Connect again.'
        : access
          ? 'Plug the organ’s USB cable into the computer. It’ll be found by itself.'
          : 'Plug in the organ’s USB cable, press Connect, then choose Allow when Chrome asks.';
  $('connect').hidden = !!access || problem === 'unsupported';
  $('portRow').hidden = organ.ports.length < 2;
  $('port').replaceChildren(...organ.ports.map((p) => new Option(p.name, p.id, false, p.id === port?.id)));
}

function playTestNotes(notes = [24, 26, 28, 29, 31].map((n) => setup.low + n)) {
  cancelNext();
  player.pause();
  organ.speaker.wake();
  const start = Math.max(performance.now() + 50, player.lastSent + 5);
  notes.forEach((note, i) => {
    organ.send([0x90 | setup.channel, note, 100], start + i * 400);
    organ.send([0x80 | setup.channel, note, 0], start + i * 400 + 360);
  });
  player.lastSent = start + notes.length * 400;
  render();
}

function silenceStuckNote() {
  cancelNext();
  stopSweep();
  keyboard.releaseAll();
  player.silenceEverything();
  render();
}

function openOrganDialog(matching = false) {
  renderOrgan();
  renderPipeList();
  $('match').open = matching;
  $('organDialog').showModal();
  if (matching) $('match').scrollIntoView();
}

function buildSetup() {
  $('channel').append(...Array.from({ length: 16 }, (_, c) => new Option(`Channel ${c + 1}`, c, false, c === setup.channel)));
  $('low').append(...Array.from({ length: 37 }, (_, i) => new Option(noteName(24 + i), 24 + i, false, 24 + i === setup.low)));
  $('fitMine').checked = setup.fitMine;
  const change = async (values) => {
    stop();
    keyboard.releaseAll(); // on the old channel
    Object.assign(setup, values);
    localStorage.setItem('organ-setup', JSON.stringify(setup));
    buildPipes();
    if (current) await select(current);
    render();
  };
  $('channel').onchange = (e) => change({ channel: Number(e.target.value) });
  $('low').onchange = (e) => change({ low: Number(e.target.value) });
  $('fitMine').onchange = (e) => change({ fitMine: e.target.checked });
  $('tryChannel').onclick = () => playTestNotes();
  $('tryLow').onclick = () => playTestNotes([setup.low]);
  buildPipes();
}

function buildPipes() {
  pipes.build(setup.low, PIPES);
  keyboard.build(setup.low, PIPES);
  lastPipe = null;
  renderPipeNotes();
}

// ---- Pipes that need attention ----

const PIPE_WORDS = { silent: 'silent', tune: 'out of tune' };

function renderPipeNotes() {
  for (const [note, key] of keyboard.keys) {
    const wrong = pipeNotes[note - setup.low];
    key.classList.toggle('silent', wrong === 'silent');
    key.classList.toggle('tune', wrong === 'tune');
    key.setAttribute('aria-label', `${noteName(note)}, pipe ${note - setup.low + 1}${wrong ? `, ${PIPE_WORDS[wrong]}` : ''}`);
  }
  $('pipeNote').hidden = lastPipe === null || recorder.on;
  if (lastPipe === null) return;
  const now = pipeNotes[lastPipe - setup.low] || '';
  $('pipeNoteName').textContent = `Pipe ${lastPipe - setup.low + 1}, ${noteName(lastPipe)}, is`;
  for (const button of document.querySelectorAll('[data-pipe]')) button.setAttribute('aria-pressed', button.dataset.pipe === now);
}

function notePipe(pipe, state) {
  if (state) pipeNotes[pipe] = state;
  else delete pipeNotes[pipe];
  localStorage.setItem('pipe-notes', JSON.stringify(pipeNotes));
  renderPipeNotes();
}

function markPipe(state) {
  stopSweep(); // so that it's clear which pipe is meant
  keyboard.releaseAll();
  notePipe(lastPipe - setup.low, state);
}

const pipeList = () => Object.entries(pipeNotes)
  .map(([pipe, wrong]) => `Pipe ${Number(pipe) + 1} (${noteName(setup.low + Number(pipe))}): ${PIPE_WORDS[wrong]}`);

function renderPipeList() {
  const lines = pipeList();
  $('pipeList').hidden = !lines.length;
  $('pipeListItems').replaceChildren(...lines.map((line) => make('li', '', line)));
  $('copyPipes').textContent = 'Copy this list';
}

// ---- Tuning ----

const tuner = new Tuner({
  count: PIPES,
  setup,
  connected: () => !!organ.port,
  send: (data) => organ.send(data, performance.now()),
  pipes: { get: () => pipeNotes, mark: notePipe },
  onActive: () => keepAwake(busy()),
});

function openTuner() {
  stop();
  if (!organ.port) organ.speaker.wake();
  tuner.open();
}

// ---- Recording ----

function startRecording() {
  stopSweep();
  keyboard.releaseAll();
  recorder.start();
  $('keyName').textContent = 'Recording. Start whenever you’re ready.';
  renderRecording();
}

function renderRecording() {
  $('record').lastChild.textContent = recorder.on ? 'Finish recording' : 'Record';
  $('record').classList.toggle('on', recorder.on);
  $('sweep').disabled = recorder.on;
  renderPipeNotes();
}

async function finishRecording() {
  if (!recorder.on) return;
  keyboard.releaseAll(); // while it's still listening
  const data = recorder.finish();
  renderRecording();
  if (!data) {
    $('keyName').textContent = 'Nothing was played, so nothing was saved.';
    return;
  }
  const taken = new Set(songs.map((s) => s.title));
  let n = 1;
  while (taken.has(`Recording ${n}`)) n++;
  const song = {
    name: `recording ${crypto.randomUUID()}`, title: `Recording ${n}`, by: '', group: MINE,
    data, duration: parseMidi(data).duration, speed: 1, fit: true,
  };
  await saveSong(song);
  navigator.storage?.persist?.();
  songs.push(song);
  sortSongs();
  $('keyboardDialog').close();
  $('search').value = '';
  show({ kind: 'group', group: MINE });
  source = view;
  if (await select(song)) render();
  showCurrent();
  openDetails(song, 'Your recording is saved');
}

function openKeyboard() {
  stop();
  if (!organ.port) organ.speaker.wake();
  $('keyboardDialog').showModal();
}

// Sounds each pipe from the lowest to the highest.
let sweepTimer = null;
function sweep(note = setup.low) {
  keyboard.releaseAll();
  if (note >= setup.low + PIPES) return stopSweep();
  $('sweep').textContent = 'Stop here';
  keyboard.press(note);
  sweepTimer = setTimeout(sweep, 700, note + 1);
}

function stopSweep() {
  clearTimeout(sweepTimer);
  sweepTimer = null;
  $('sweep').textContent = 'Play every pipe in turn';
}

// ---- The song list ----

async function addFiles(files) {
  let added = 0;
  let last = null;
  const found = []; // songs with notes the organ can't play
  const refused = [];
  if (files.length === 1 && /\.json$/i.test(files[0].name)) {
    await restoreBackup(files[0]);
    return null;
  }
  for (const file of files) {
    try {
      const data = await file.arrayBuffer();
      const { duration } = parseMidi(data);
      const old = songs.find((s) => !s.starter && s.name === file.name);
      const song = { name: file.name, title: old?.title || titleFrom(file.name), by: old?.by || '', group: MINE, data, duration, speed: old?.speed || 1, adjust: old?.adjust };
      await saveSong(song);
      if (old) Object.assign(old, song);
      else songs.push(song);
      last = old || song;
      added++;
      const count = !last.adjust && misfits(last);
      if (count) found.push([last, count]);
    } catch (e) {
      if (!(e instanceof NotMidiError)) console.error(e);
      refused.push(file.name);
    }
  }
  sortSongs();
  $('search').value = '';
  if (added) show({ kind: 'group', group: MINE });
  else render();
  if (added) navigator.storage?.persist?.();
  const parts = [];
  if (added) parts.push(`Added ${added} ${added === 1 ? 'song' : 'songs'}.`);
  if (refused.length) {
    parts.push(`${refused.length === 1 ? `“${refused[0]}” isn’t` : `${refused.length} files aren’t`} in MIDI format. If they came from Anvil Studio, save them there as MIDI (.mid) files first.`);
  }
  if (parts.length) toast(parts.join(' '), refused.length ? 12000 : 5000);
  if (found.length) askToAdjust(found);
  return last;
}

const sortSongs = () =>
  songs.sort((a, b) => GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group)
    || a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: 'base' }));

// Hands a file to the browser, which puts it in the Downloads folder.
function download(name, data, type) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([data], { type }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}

// The name and so on of a song he added or recorded.
function openDetails(song, heading = 'Change this song') {
  $('detailsTitle').textContent = heading;
  $('songTitle').value = song.title;
  $('songBy').value = song.by || '';
  $('detailsForm').onsubmit = async (e) => {
    e.preventDefault();
    const title = $('songTitle').value.trim();
    if (!title) return $('songTitle').focus();
    Object.assign(song, { title, by: $('songBy').value.trim() });
    $('detailsDialog').close();
    await saveSong(song);
    sortSongs();
    render();
    showCurrent();
  };
  $('copySong').onclick = () => {
    const title = $('songTitle').value.trim() || song.title;
    download(`${title.replace(/[\\/:*?"<>|]/g, ' ')}.mid`, song.data, 'audio/midi');
    $('detailsDialog').close();
    toast('Saved a copy in the Downloads folder.');
  };
  $('removeSong').onclick = () => { $('detailsDialog').close(); remove(song); };
  const count = misfits(song);
  $('adjustPart').hidden = !count;
  if (count) $('adjustWords').textContent = `${misfitWords(count)} for the organ’s 49 pipes. Adjusting moves them to pipes it has. Your file isn’t changed.`.replace(/^1 of its/, 'One of its');
  $('adjustSong').checked = !!song.adjust;
  $('adjustSong').onchange = (e) => setAdjust(song, e.target.checked);
  $('detailsDialog').showModal();
  $('songTitle').select();
}

function backUp() {
  const mine = songs.filter((s) => !s.starter);
  download(`Organ Player backup ${new Date().toLocaleDateString('en-CA')}.json`, makeBackup(mine, localStorage), 'application/json');
  $('helpDialog').close();
  toast('Saved the backup in the Downloads folder. Copy it to a USB stick or Google Drive to keep it safe.', 12000);
}

async function restoreBackup(file) {
  const backup = readBackup(await file.text());
  if (!backup) return toast(`“${file.name}” isn’t a backup from this app.`);
  stop();
  const missing = backup.songs.filter((s) => !songs.some((o) => o.name === s.name));
  if (missing.length > 50) toast(`Adding ${missing.length} songs. This may take a minute…`, 60000);
  for (const song of missing) await saveSong(song);
  const lists = restoreLists(backup, localStorage);
  const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  sessionStorage.setItem('after-reload', missing.length || lists
    ? `Brought back ${count(missing.length, 'song')} and ${count(lists, 'playlist')}.`
    : 'Everything in that backup is already here.');
  location.reload(); // so that every setting is read afresh
}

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
  show(ALL);
  $('helpDialog').close();
  toast(missing.length ? `Brought back ${missing.length} ${missing.length === 1 ? 'song' : 'songs'}.` : 'All the starter songs are already here.');
}

const named = (names) => {
  const byName = new Map(songs.map((s) => [s.name, s]));
  return names.map((n) => byName.get(n)).filter(Boolean);
};

function songsIn({ kind, group, names, id }) {
  if (kind === 'group') return songs.filter((s) => s.group === group);
  if (kind === 'recent') return named(names);
  if (kind === 'playlist') return named(playlist(id)?.songs || []);
  return kind === 'all' ? songs : [];
}

function shownSongs() {
  const query = $('search').value.trim().toLowerCase().replaceAll('’', "'");
  return songsIn(view).filter((s) =>
    `${s.title} ${s.by || ''}`.toLowerCase().replaceAll('’', "'").includes(query));
}

function show(next) {
  view = next;
  editing = false;
  // A search carries over from one kind of music to another, but not into lists.
  if (!['all', 'group'].includes(next.kind)) $('search').value = '';
  render();
  $('page').scrollTop = 0;
}

const make = (tag, className, text) => {
  const e = document.createElement(tag);
  e.className = className;
  e.textContent = text;
  return e;
};

// `key` lets the button keep the keyboard focus when the list is drawn again.
function makeButton(className, text, key, onclick) {
  const button = make('button', className, text);
  button.type = 'button';
  button.dataset.key = key;
  button.onclick = onclick;
  return button;
}

const songCount = (n) => `${n} ${n === 1 ? 'song' : 'songs'}`;

// The stop knobs that choose what the list shows.
function renderKnobs() {
  if (view.kind === 'playlist' && !playlist(view.id)) view = { kind: 'playlists' };
  const knob = (text, count, pressed, open) => {
    const button = makeButton('knob', '', `knob ${text}`, open);
    const face = make('span', 'face', '');
    face.append(make('span', 'word', text), make('span', 'count', count));
    button.append(face);
    button.setAttribute('aria-label', `${text}, ${count}`);
    button.setAttribute('aria-pressed', pressed);
    return button;
  };
  const recent = named(recentNames());
  $('groups').replaceChildren(
    knob('All', songs.length, view.kind === 'all', () => show(ALL)),
    // The order is taken as it stands now, so songs don't jump about as they're
    // played and Next works its way down.
    knob('Recent', recent.length, view.kind === 'recent', () => show({ kind: 'recent', names: recentNames() })),
    knob('Playlists', playlists().length, view.kind.startsWith('playlist'), () => show({ kind: 'playlists' })),
    ...GROUPS.filter((g) => g !== ROLLS || songs.some((s) => s.group === g)).map((g) => knob(g, songs.filter((s) => s.group === g).length, view.group === g,
      () => show({ kind: 'group', group: g }))),
  );
}

function renderSongs() {
  renderKnobs();
  const shown = shownSongs();
  const list = (rows) => {
    const ul = document.createElement('ul');
    ul.append(...rows);
    return rows.length ? [ul] : [];
  };
  let title = { all: 'All songs', recent: 'Recently played', group: view.group }[view.kind];
  let actions = shuffleButton(shown);
  let content;
  if (view.kind === 'playlists') {
    title = 'Playlists';
    actions = [newPlaylistButton()];
    content = list(playlists().map(playlistRow));
  } else if (view.kind === 'all') {
    content = GROUPS.flatMap((g) => {
      const rows = shown.filter((s) => s.group === g).map(songRow);
      return rows.length ? [make('h3', '', g), ...list(rows)] : [];
    });
  } else {
    content = list(shown.map(songRow));
    if (view.kind === 'playlist') {
      title = playlist(view.id).title;
      actions = playlistActions(actions);
    }
  }
  $('viewTitle').textContent = title;
  document.body.dataset.view = view.kind;
  $('viewActions').replaceChildren(...actions);
  $('search').parentElement.hidden = editing; // leaves room for the playlist's name
  $('noMatch').textContent = content.length ? '' : whyEmpty();
  $('noMatch').hidden = content.length > 0;
  $('songs').replaceChildren(...content);
}

// Plays everything in the list in a random order, until stopped.
function shuffleButton(shown) {
  if (shown.length < 2) return [];
  return [makeButton('button', 'Shuffle', 'shuffle', () => {
    const names = shuffled(shown.map((s) => s.name));
    setNonstop(true);
    playSong(named(names)[0], { kind: 'recent', names, shuffled: true });
  })];
}

function whyEmpty() {
  if (view.kind === 'playlists') return 'You don’t have any playlists yet. Press New playlist to make one.';
  if (view.kind === 'all' || songsIn(view).length) return 'No songs match. Clear the “Find a song” box to see them all.';
  if (view.kind === 'recent') return 'Songs you play will show up here, with the latest at the top.';
  if (view.kind === 'playlist') return 'This playlist is empty. Find a song you like and press the + beside it.';
  return view.group === MINE
    ? 'Your own songs will show up here. Press Add music to bring them in.'
    : 'There are no songs here. Help can bring back the ones that came with the app.';
}

function songRow(song, i, all) {
  const li = document.createElement('li');
  const pick = makeButton('pick', '', `pick ${song.name}`, () => playSong(song));
  pick.append(
    make('span', 'name', song.title),
    make('span', 'by', song.by || ''),
    make('span', 'time', clock(song.duration / (song.speed || 1))),
  );
  li.append(pick);
  const isCurrent = song === current;
  if (isCurrent) {
    li.className = 'current';
    pick.setAttribute('aria-current', 'true');
  }
  const extra = (text, label, onclick, disabled = false) => {
    const button = makeButton('extra', text, `${label} ${song.name}`, onclick);
    button.setAttribute('aria-label', `${label} ${song.title}`);
    button.title = label.replace(/:$/, '');
    button.disabled = disabled;
    li.append(button);
    return button;
  };
  if (editing) {
    const { id } = view;
    const swapWith = (other) => () => { swapInPlaylist(id, song.name, other.name); render(); };
    extra('Up', 'Move up:', swapWith(all[i - 1]), i === 0);
    extra('Down', 'Move down:', swapWith(all[i + 1]), i === all.length - 1);
    extra('Take off', 'Take off this playlist:', () => { putInPlaylist(id, song.name, false); render(); });
    return li;
  }
  const add = extra('+', 'Add to a playlist:', () => openAddTo(song));
  if (isCurrent) add.append(make('span', 'words', ' Playlist'));
  else add.classList.add('plus');
  // In a playlist this would look like taking the song off just that list.
  if (isCurrent && ['all', 'group'].includes(view.kind)) {
    if (song.starter) extra('Remove', 'Remove from the app:', () => remove(song));
    else extra('Change', 'Rename, copy or remove:', () => openDetails(song));
  }
  return li;
}

// ---- Playlists ----

const newPlaylistButton = () => makeButton('button', 'New playlist', 'new', () =>
  askName('New playlist', playlists().length ? '' : 'Favorites', (title) =>
    show({ kind: 'playlist', id: createPlaylist(title).id })));

function playlistRow(p) {
  const members = named(p.songs);
  const li = document.createElement('li');
  const pick = makeButton('pick', '', `list ${p.id}`, () => show({ kind: 'playlist', id: p.id }));
  pick.append(make('span', 'name', p.title), make('span', 'by', ''), make('span', 'time', songCount(members.length)));
  li.append(pick);
  return li;
}

function playlistActions(shuffle) {
  const p = playlist(view.id);
  const first = songsIn(view)[0];
  const edit = makeButton('button', editing ? 'Done' : 'Change', 'edit', () => { editing = !editing; $('search').value = ''; render(); });
  if (editing) {
    return [
      makeButton('button', 'Rename', 'rename', () => askName('Rename playlist', p.title, (title) => { renamePlaylist(p.id, title); render(); })),
      makeButton('button', 'Delete playlist', 'delete', () => {
        const undo = deletePlaylist(p.id);
        show({ kind: 'playlists' });
        toast(`Deleted “${p.title}”.`, 10000, () => { undo(); render(); });
      }),
      edit,
    ];
  }
  const playAll = makeButton('button primary', 'Play all', 'all', () => {
    setNonstop(true);
    playSong(first);
  });
  playAll.disabled = !first;
  return [playAll, ...shuffle, edit];
}

// Asks for a playlist's name, then hands it to `use`.
function askName(heading, suggestion, use) {
  $('nameTitle').textContent = heading;
  $('nameInput').value = suggestion;
  $('nameForm').onsubmit = (e) => {
    e.preventDefault();
    const title = $('nameInput').value.trim();
    if (!title) return $('nameInput').focus();
    $('nameDialog').close();
    use(title);
  };
  $('nameDialog').showModal();
  $('nameInput').select();
}

function openAddTo(song) {
  $('addToTitle').textContent = `Add “${song.title}” to a playlist`;
  const fill = () => {
    const all = playlists();
    $('addToLists').replaceChildren(...all.map((p) => {
      const label = make('label', 'tick', '');
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.checked = p.songs.includes(song.name);
      box.onchange = () => { putInPlaylist(p.id, song.name, box.checked); render(); };
      label.append(box, make('span', '', p.title));
      return label;
    }));
    $('newName').value = all.length ? '' : 'Favorites';
  };
  $('addToForm').onsubmit = (e) => {
    e.preventDefault();
    const title = $('newName').value.trim();
    if (!title) return $('newName').focus();
    putInPlaylist(createPlaylist(title).id, song.name, true);
    fill();
    render();
  };
  fill();
  $('addToDialog').showModal();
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
  $('seek').style.setProperty('--done', `${$('seek').value / 10}%`);
  $('elapsed').textContent = clock((($('seek').value / 1000) * duration) / speed);
  $('total').textContent = clock(duration / speed);
  pipes.show([...[...player.sounding.values()].map(([, note]) => note), ...keyboard.down]);
}

function render() {
  $('title').textContent = current ? (nextTimer ? `Up next: ${current.title}` : current.title) : 'Pick a song';
  $('by').textContent = current ? current.by || '' : 'Pick any song to hear it.';
  document.body.classList.toggle('playing', player.playing);
  const pausable = player.playing || !!nextTimer;
  $('playText').textContent = pausable ? 'Pause' : 'Play';
  $('playIcon').setAttribute('d', pausable ? 'M6 5h4.2v14H6zM13.8 5H18v14h-4.2z' : 'M7 4.5v15L20 12z');
  for (const id of ['play', 'stop', 'seek', 'slower', 'faster']) $(id).disabled = !current;
  $('next').disabled = !following();
  $('speed').textContent = `${Math.round((current?.speed || 1) * 100)}%`;
  renderSongsKeepingFocus();
  renderPosition();
  renderOrgan();
  ticker.postMessage(player.playing);
  keepAwake(busy());
}

function renderSongsKeepingFocus() {
  const { key } = document.activeElement?.dataset || {};
  renderSongs();
  if (!key) return;
  [...document.querySelectorAll('[data-key]')].find((b) => b.dataset.key === key)?.focus({ preventScroll: true });
}

const busy = () => player.playing || !!nextTimer || tuner.active;

// Stop the screen (and with it the Chromebook) going to sleep during a song.
async function keepAwake(on) {
  if (!on) {
    wakeLock?.release();
    wakeLock = null;
  } else if (!wakeLock && !document.hidden && navigator.wakeLock) {
    try {
      const lock = await navigator.wakeLock.request('screen');
      lock.onrelease = () => { if (wakeLock === lock) wakeLock = null; };
      if (busy()) wakeLock = lock;
      else lock.release();
    } catch { /* low battery: play on without it */ }
  }
}

let toastTimer;
function toast(text, ms = 6000, undo, word = 'Undo') {
  clearTimeout(toastTimer);
  $('toastText').textContent = text;
  $('undo').hidden = !undo;
  $('undo').textContent = word;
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
$('search').oninput = () => {
  if (view.kind === 'playlists') view = ALL;
  render();
};
$('play').onclick = playOrPause;
$('stop').onclick = stop;
$('next').onclick = () => {
  const song = advance();
  playSong(song, current ? source || view : view);
};
$('slower').onclick = () => changeSpeed(-5);
$('faster').onclick = () => changeSpeed(5);
$('seek').oninput = () => { dragging = true; renderPosition(); };
$('seek').onchange = () => {
  dragging = false;
  cancelNext();
  player.seek(($('seek').value / 1000) * player.song.duration);
  render();
};
function setNonstop(on) {
  $('nonstop').checked = on;
  localStorage.setItem('keep-going', on ? 'yes' : 'no');
}
$('nonstop').checked = localStorage.getItem('keep-going') === 'yes';
$('nonstop').onchange = (e) => { setNonstop(e.target.checked); render(); };

$('status').onclick = () => openOrganDialog();
$('keyboard').onclick = openKeyboard;
$('tuning').onclick = openTuner;
$('sweep').onclick = () => {
  // Stopping leaves nothing sounding, but the name of the last pipe stays up.
  if (sweepTimer) { stopSweep(); keyboard.releaseAll(); } else sweep();
};
for (const [id, way] of [['keysDown', -1], ['keysUp', 1]]) {
  $(id).onclick = () => document.querySelector('.keybed').scrollBy({ left: way * $('keys').offsetWidth / 4, behavior: 'smooth' });
}
$('allOff').onclick = silenceStuckNote;
$('record').onclick = () => (recorder.on ? finishRecording() : startRecording());
for (const button of document.querySelectorAll('[data-pipe]')) button.onclick = () => markPipe(button.dataset.pipe);
$('copyPipes').onclick = async () => {
  await navigator.clipboard.writeText(`Organ pipes to look at\n${pipeList().join('\n')}`);
  $('copyPipes').textContent = 'Copied';
};
for (const choice of document.getElementsByName('chord')) {
  choice.onchange = () => {
    stopSweep();
    keyboard.releaseAll();
    const chords = chordChoice()[1].length > 1;
    lastPipe = null;
    renderPipeNotes();
    $('keyName').textContent = chords ? 'Press a key to hear its chord' : '49 keys, one for each pipe';
    $('latchText').textContent = chords ? 'Keep each chord on until I press another' : 'Keep notes on until I press them again';
  };
}
$('latch').onchange = () => { stopSweep(); keyboard.releaseAll(); };
$('keys').addEventListener('pointerdown', stopSweep, true);
// Songs go round silent pipes, and one may have been marked.
const refit = async () => {
  if (current && !player.playing && !nextTimer && await select(current)) render();
};
$('keyboardDialog').onclose = () => {
  stopSweep();
  if (recorder.on) return finishRecording();
  keyboard.releaseAll();
  refit();
};
$('tunerDialog').addEventListener('close', refit);
$('help').onclick = () => $('helpDialog').showModal();
const helpActions = {
  test: () => playTestNotes(),
  panic: silenceStuckNote,
  tuning: () => { $('helpDialog').close(); openTuner(); },
  match: () => { $('helpDialog').close(); openOrganDialog(true); },
  keyboard: () => { $('helpDialog').close(); openKeyboard(); },
  restore: bringBackStarters,
  backUp,
  putBack: () => { $('helpDialog').close(); $('files').click(); },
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
addEventListener('pagehide', () => {
  cancelNext();
  stopSweep();
  tuner.stop();
  keyboard.releaseAll();
  player.pause();
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) keepAwake(busy());
});

// ---- Start ----

buildSetup();
songs = (await allSongs()).map((s) => ({ ...s, group: s.group === ROLLS ? ROLLS : MINE }));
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
  if (!song) return;
  source = view;
  if (await select(song)) render();
});

const news = sessionStorage.getItem('after-reload');
if (news) toast(news);
sessionStorage.removeItem('after-reload');

// ---- New versions ----
// They download by themselves. Offer to switch, but never during a song.

let waiting = null;
function offerUpdate() {
  if (!waiting || player.playing || nextTimer || !$('toast').hidden || document.querySelector('dialog[open]')) return;
  const worker = waiting;
  waiting = null; // ask once; otherwise it switches the next time the app opens
  toast('There’s a newer version of this app.', 20000, () => {
    navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true });
    worker.postMessage('update');
  }, 'Update now');
}

const registration = await navigator.serviceWorker?.register('sw.js').catch(console.error);
if (registration) {
  const watch = (worker) => {
    if (!worker || !navigator.serviceWorker.controller) return; // the first visit isn't an update
    const ready = () => { if (worker.state === 'installed') waiting = worker; };
    ready();
    worker.addEventListener('statechange', ready);
  };
  watch(registration.waiting || registration.installing);
  registration.addEventListener('updatefound', () => watch(registration.installing));
  setInterval(offerUpdate, 3000);
  setInterval(() => registration.update().catch(() => {}), 6 * 3600 * 1000); // for when the app is left open
}
