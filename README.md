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
5. Click the brass plate at top right, open **Set up this organ**, and use
   **Try it** to find the organ's channel and its lowest pipe. It starts out set
   for 49 pipes from C2 to C6 on channel 1.
6. Press **Add music** and select all of his own `.mid` files.

With no organ plugged in, songs play through the computer's speaker.

## Starter songs

126 calliope tunes, hymns, carols and classical pieces come with the app. They
contain only notes, and each is rearranged as it loads to fit the organ's 49
pipes. See [songs/CREDITS.md](songs/CREDITS.md)
for sources and terms. To add or change them, edit `tools/songs.json` and follow
the notes at the top of `tools/build-songs.mjs`.

A backup file can also carry songs marked with the group `Band organ`. They get a
knob of their own, so a large collection added that way stays apart from his own
songs.

## Music from Anvil Studio

The app plays standard MIDI files (`.mid`). Songs kept in Anvil Studio's own
format need saving from Anvil Studio as MIDI files first. Channels, program
changes, controllers and SysEx are sent exactly as they
are in the file, unless **Also fit the songs I add myself** is ticked in the
organ setup.

When a song has notes outside the organ's 49 pipes, the app says so and offers
to adjust it. That moves notes only, and leaves channels, stops and the file
itself alone. It can be switched on or off for each song under **Change**.

## Using it

- **Space** plays or pauses, **Esc** stops.
- Speed is remembered for each song.
- **Recent** lists the last 50 songs played, and **Playlists** holds his own lists.
  Press **+** beside a song to put it in one.
- **Shuffle**, above the songs, plays the list in a random order until stopped,
  mixing it again each time round. **Play nonstop** does the same in order.
- On an iPhone the app plays through the phone. Safari has no Web MIDI, so it
  can't play the organ.
- **Change**, beside a song he added or recorded, renames it, saves a copy as a
  `.mid` file, or removes it.
- **Help**, on the right, answers the common questions in plain language.
- **Keyboard**, on the right, sounds single pipes, chords, or all 49 pipes
  in turn. **Record** there saves what's played on the screen's keys as a song.
- **Tuning**, on the right, plays pipes and listens with the microphone.
  **Tune one pipe** shows how flat or sharp it is, **Check all pipes** makes a
  report to print, and **Just listen** turns a phone into a dial beside the pipe.
  **Practice, without the organ** does all that on a make-believe organ.
- After sounding a pipe, mark it **Silent** or **Out of tune**. Fitted songs play
  a silent pipe's notes an octave away, and the brass plate shows the whole list.
- If a pipe won't stop: click the brass plate at top right, then
  **Silence a stuck note**.
- Songs are stored on the computer, inside the app, and clearing Chrome's data
  for the site erases them. **Help → How do I back up my songs and playlists?**
  saves everything in one file. Putting it back only adds what's missing.
- New versions download by themselves, and the app offers **Update now** when no
  song is playing.

## How tuning works

`pitch.js` finds a pipe's pitch from all the overtones it can hear, so low pipes
work on small microphones. In tests with made-up pipe sounds it's within about a
cent; that isn't a promise about a real room. By default pipes are compared with
the middle pitch of the whole organ, not A = 440, because they all go sharp
together as the room warms. Sound is analysed as it arrives and never stored.

## Development

Plain HTML, CSS and JavaScript with no build step. `npm start` serves it at
http://localhost:8000 and `npm test` runs the tests. It can be hosted anywhere
that serves static files over **https** (Chrome only allows MIDI there).

After changing any file, bump `VERSION` in `sw.js`, or computers that already
have the app will keep the old copy.
