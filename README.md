# Organ Player

A simple app for a Chromebook that plays MIDI files on a pipe organ. Pick a
song, press Play. It runs in Chrome, sends MIDI over USB, and works without
internet once installed.

Open it at **https://ydgunz.github.io/organ-player-app/**

## Setting up the Chromebook

1. Open the address above in Chrome.
2. Install it: the install icon at the right of the address bar, or
   **⋮ → Cast, save, and share → Install page as app**. Then right-click its
   icon and choose **Pin to shelf**.
3. Plug in the organ's USB MIDI cable. Press **Connect to the organ**, then
   **Connect** again in the window, and choose **Allow**.
4. Press **Play test notes** to check the organ answers.
5. Click the organ status at top left, open **Set up this organ**, and use
   **Try it** to find the organ's channel and its lowest pipe. It starts out set
   for 49 pipes from C2 to C6 on channel 1.
6. Press **Add music** and select all of his own `.mid` files.

With no organ plugged in, songs play through the computer's speaker.

## Starter songs

101 calliope tunes, hymns, carols and classical pieces come with the app. They
contain only notes, and each is rearranged as it loads to fit the organ's 49
pipes. See [songs/CREDITS.md](songs/CREDITS.md)
for sources and terms. To add or change them, edit `tools/songs.json` and follow
the notes at the top of `tools/build-songs.mjs`.

## Music from Anvil Studio

The app plays standard MIDI files (`.mid`). Songs kept in Anvil Studio's own
format need saving from Anvil Studio as MIDI files first. Channels, program
changes, controllers and SysEx are sent exactly as they
are in the file, unless **Also fit the songs I add myself** is ticked in the
organ setup.

## Using it

- **Space** plays or pauses, **Esc** stops.
- Speed is remembered for each song.
- **Recent** lists the last 50 songs played, and **Playlists** holds his own lists.
  Press **+** beside a song to put it in one.
- **Help**, at the top right, answers the common questions in plain language.
- **Keyboard**, at the top right, sounds single pipes, chords, or all 49 pipes
  in turn.
- If a pipe won't stop: click the organ status at top left, then
  **Silence a stuck note**.
- Songs are stored on the computer, inside the app. Keep the original files as
  a backup: clearing Chrome's data for the site erases the app's copies.

## Development

Plain HTML, CSS and JavaScript with no build step. `npm start` serves it at
http://localhost:8000 and `npm test` runs the tests. It can be hosted anywhere
that serves static files over **https** (Chrome only allows MIDI there).

After changing any file, bump `VERSION` in `sw.js`, or computers that already
have the app will keep the old copy.
