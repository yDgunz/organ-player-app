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
5. Match the starter songs to the organ: click the organ status at top left, open
   **Match the starter songs to this organ**, and use **Try it** to find which
   channel plays each keyboard and the pedals.
6. Press **Add music** and select all of his own `.mid` files.

With no organ plugged in, songs play through the computer's speaker.

## Starter songs

68 hymns, carols and classical pieces come with the app. They contain only notes,
so they never change the organ's stops. See [songs/CREDITS.md](songs/CREDITS.md)
for sources and terms. To add or change them, edit `tools/songs.json` and follow
the notes at the top of `tools/build-songs.mjs`.

## Music from Anvil Studio

The app plays standard MIDI files (`.mid`). Songs kept in Anvil Studio's own
format need saving from Anvil Studio as MIDI files first. Channels, program
changes, controllers and SysEx are sent exactly as they are in the file.

## Using it

- **Space** plays or pauses, **Esc** stops.
- Speed is remembered for each song.
- **Help**, at the top right, answers the common questions in plain language.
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
