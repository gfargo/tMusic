# tMusic 🎶

[![npm](https://img.shields.io/npm/v/@gfargo/tmusic)](https://www.npmjs.com/package/@gfargo/tmusic)
[![Node.js 22+](https://img.shields.io/badge/node-%3E%3D22-339933?logo=node.js&logoColor=white)](https://nodejs.org)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Start the tMusic terminal apps together, in time.

![tmusic band: tDrums and tBass side by side with tSynth below them, and tFx down the right showing each app's level, all at 110 BPM. tDrums plays a step pattern and reads "sync: leading", tBass plays its bass line and reads "sync: following tdrums", tSynth has a note lit on its keyboard, and tFx follows tdrums too](media/tmusic-band.gif)

`tmusic band` opens one tmux window with a pane for [tDrums](https://github.com/gfargo/tDrums), [tBass](https://github.com/gfargo/tBass), [tSynth](https://github.com/gfargo/tSynth) and [tFx](https://github.com/gfargo/tFx). Each app starts with `--sync`, so they all play on one beat, and each one sends its sound through tFx's reverb and echo.

- **One command for a jam**: name the apps (`tmusic drums bass`) or a preset (`tmusic band`)
- **In time**: the first app leads the beat, and the others wait for it and follow its tempo
- **tFx in every jam**, in a narrow pane on the side or along the top, unless you say `--no-fx`
- **A pane for each app** at least as big as the app needs, or a message saying how big a window the jam needs
- **Installed or not**: each app runs its installed command, or the latest version through npx
- **No tmux? No problem**: tmusic prints the command for each terminal, or opens a tab for each one in kitty, WezTerm, iTerm2 or macOS Terminal
- **One MIDI controller for the whole jam**: its device or track buttons pick the app you play, record and loop work that app, the pads play tDrums and the knobs move tFx
- **A guide to the chords**: add `guide`, and [tGuide](https://github.com/gfargo/tGuide) names the chord the jam is playing and lights the pads that go well next
- **`tmusic again`** starts the last jam again, with its layout and flags

## Install

tMusic needs Node.js 22 or newer, and [tmux](https://github.com/tmux/tmux) to put the apps in one window (`brew install tmux` or `apt install tmux`). Without tmux it still works: see [Without tmux](#without-tmux).

```bash
npx @gfargo/tmusic band
# or
npm install --global @gfargo/tmusic
tmusic band
```

The apps don't need installing first. One that isn't on your PATH runs with `npx -y @gfargo/<app>@latest`, and tmusic says which:

```text
$ tmusic band -- --tempo 110
Asking npx for tSynth, to see what it takes...
tmusic: tDrums, tBass, tSynth and tFx, on one beat
  tDrums  installed (/usr/local/bin/tdrums), leads the beat at 110 BPM
  tBass   installed (/usr/local/bin/tbass)
  tSynth  not installed, runs with npx -y @gfargo/tsynth@latest
  tFx     installed (/usr/local/bin/tfx)
  MIDI: from every MIDI device, the keys and buttons go to tSynth first, and the device or track buttons switch between tSynth, tDrums and tBass; the pads to tDrums; the knobs and faders to tFx; a fader each for how loud tDrums, tBass and tSynth are, from the left. --midi-keys picks who is first, --midi-pads and --midi-knobs who gets those

Started the tmux session tmusic: tFx on the right, the others in 2 rows (2 + 1). The others wait for tDrums to start the beat.
Ctrl+C in a pane quits that app, and the pane closes with it.
To end the whole jam: tmusic stop, or tmux kill-session -t tmusic, or the tmux prefix (Ctrl+B unless you moved it) then & in its window.
Prefix then D leaves the jam playing, and tmux attach -t tmusic comes back to it.
```

## Apps and presets

![tmusic list: the presets (band, rhythm, keys, beats, live, learn) with the apps in each, then the apps with their commands, the smallest pane each one draws in, and what each one is for](media/tmusic-list.svg)

Name apps by their short name (`drums`), their command (`tdrums`) or their package (`@gfargo/tdrums`), and mix them with presets: `tmusic beats bass`. `tmusic list` shows them all.

Name an app twice to play two of it: `tmusic drums piano piano` opens tPiano and tPiano 2. Each keeps its own loop or patterns, and has its own fader, its own row in tFx and its own turn at the controller. `piano-2` names the second one, as in `--midi-keys piano-2`. There's only ever one tFx and one tGuide, and an app that a preset already has still plays once.

| App       | Runs                                               | Smallest pane |
| --------- | -------------------------------------------------- | ------------- |
| `drums`   | [tDrums](https://github.com/gfargo/tDrums)         | 44×18         |
| `piano`   | [tPiano](https://github.com/gfargo/tPiano)         | 44×12         |
| `bass`    | [tBass](https://github.com/gfargo/tBass)           | 46×20         |
| `band`    | [tBand](https://github.com/gfargo/tBand)           | 56×18         |
| `sampler` | [tSampler](https://github.com/gfargo/tSampler)     | 50×16         |
| `synth`   | [tSynth](https://github.com/gfargo/tSynth)         | 40×18         |
| `guide`   | [tGuide](https://github.com/gfargo/tGuide)         | 40×14         |
| `fx`      | [tFx](https://github.com/gfargo/tFx), in every jam | 56×18         |

| Preset   | Apps                 | For                                                  |
| -------- | -------------------- | ---------------------------------------------------- |
| `band`   | drums + bass + synth | A whole band, one part in each app: beat, bass, lead |
| `rhythm` | drums + bass         | A rhythm section to play over                        |
| `keys`   | piano + synth        | Piano and synth, to loop one and play the other      |
| `beats`  | drums + sampler      | A beat, and your own sounds to chop and play over it |
| `live`   | band + piano         | tBand plays the backing, tPiano plays over it        |
| `learn`  | piano + bass + guide | Play, with tGuide to show which chords go next       |

tFx joins each one unless you add `--no-fx`. The apps send to it on their own while it runs.

## Playing in time

Every app that has `--sync` gets it. The first one in the line-up leads the beat: the others wait in their panes (`Waiting for tDrums to start the beat...`) until it's up, so it's the leader that sets the tempo, and then they follow it. tSampler has no beat to share: it gets `--sync` only to take turns at a MIDI controller.

Flags after `--` go to every app, and the tempo goes to the leader alone, which hands it to the others:

```bash
tmusic band -- --tempo 110 --output sox
# tdrums --sync --midi off --output sox --tempo 110
# tbass --sync --midi off --output sox
# ...
```

`tmusic band --tempo 110` does the same. An app stops on a flag it doesn't have, as each one does; its pane then shows why and stays open until you press `Enter`.

## MIDI

The [MIDI guide](https://music.griffen.codes/docs/tmusic#midi) has every control in tables, and [what a Launchkey MK3 does](https://music.griffen.codes/docs/midi/launchkey-mk3). To get your controller's pads and knobs supported, [request it](https://music.griffen.codes/midi#request).

The apps can each be played from a MIDI keyboard or pads, and on its own each one listens to every device. In a jam that would make one key play the piano, the bass and the synth at once, so tmusic shares your controller out: the keys and buttons play one app at a time, the pads stay where they are, and each app has a fader for how loud it is.

- **Device Select and Device Lock** switch to the app before and after. On a controller without those two, **Track ◀ ▶** do. Its tmux pane comes to the front, so the computer's keys play it too, and the headers of the others say `midi: on tbass`. If you've zoomed in on one app (the tmux prefix, then `z`), the next one comes up zoomed.
- **Going to a pane works too**: click an app's pane, or move to it with tmux's keys, and the controller plays that app. For this tmusic turns on tmux's `focus-events`, for the whole tmux server; only programs that ask for it notice. With `--open`, going to an app's tab does the same. tFx has no keys to play, so its pane leaves the controller where it is.
- **Play, Stop, Record and Loop** work the loop of the app you're playing. Loop closes a take without recording over it. **Stop twice** stops every app.
- **Track ◀ ▶**, on a controller with the two device buttons, change what that app plays: the pattern in tDrums and tBass, the track in tBand, the saved set in tSampler, and which of the four loops plays in tPiano and tSynth. Holding Track ▶ there copies the loop to the next place and plays the copy.
- **The faders are a mixer**: fader 1 is how loud the first app is, fader 2 the second and so on, in the order they were started, and fader 9 is all of them. The app says `Volume 64%` and keeps `vol 64%` in its header until it is full again.
- **The knobs** turn tFx when it's in the jam. Without it (`--no-fx`) they turn the app you're playing: the filter and envelope in tSynth and tBass, and in the others knob 1 is how bright it sounds and knob 8 how loud.
- **Up and down, Click, Quantise and Undo**, where your controller has them, change that app's sound (the kit in tDrums, the slice in tSampler), its click, its grid and its last layer. Hold Undo to clear the app's loop, track or pattern, and press it again to bring it back. Capture MIDI keeps what you just played, though nothing was recording: in tPiano and tSynth as a loop, or a layer over the one playing, in tBand as a layer, and in tDrums and tBass in the pattern. ▶ (scene launch) plays from the top and Stop Solo Mute mutes the app.
- **A Launchkey MK3 shows it all**: its screen names the app you're playing and says when it records, shows a knob's name and setting as you turn it, and its pads light up in the colors of the drums or slices they play. It goes back to normal when the jam ends. `tmusic lights off` leaves the keyboard alone from then on, such as for a DAW, and `tmusic lights on` brings it back. Update all the apps together: one older than tDrums 0.31, tBass 0.19, tSynth 0.17, tPiano 0.37, tBand 0.34 or tSampler 0.19 can't hear the pads and buttons while another uses the lights.
- **What's looping goes on** as you switch, so you can record a bass line, press Device Lock and play over it.

| Part                     | Goes to                                                                                               | Another app    |
| ------------------------ | ----------------------------------------------------------------------------------------------------- | -------------- |
| Keys, wheels and buttons | The app you picked. At first, the first of these in the jam: piano, synth, bass, band, sampler, drums | `--midi-keys`  |
| Drum pads                | tGuide, without it tDrums, tSampler or tBand's drums track, otherwise the app with the keys           | `--midi-pads`  |
| Knobs                    | tFx, where `L` puts one on a setting, otherwise the app you picked                                    | `--midi-knobs` |
| Faders                   | One for each app, in the order they were started; the ninth is all of them. tFx can learn them too    | `--midi-knobs` |

The start-up summary, `--dry-run` and the printed commands all show which:

```text
$ tmusic band --no-tmux
...
  MIDI: from every MIDI device, the keys and buttons go to tSynth first, and the device or track buttons switch between tSynth, tDrums and tBass; the pads to tDrums; the knobs and faders to tFx; a fader each for how loud tDrums, tBass and tSynth are, from the left. --midi-keys picks who is first, --midi-pads and --midi-knobs who gets those
...
  1. tdrums --sync --midi auto:pads+faders+active
  2. TSOUNDKIT_FADER=2 tbass --sync --midi auto:faders+active
  3. TSOUNDKIT_FADER=3 tsynth --sync --midi auto:faders+active
  4. tfx --sync --midi auto:knobs+faders
```

**Taking turns needs apps whose `--help` shows `auto:active`** in its lines for `--midi`, and a fader and the knobs need `active-knobs` there. An app that can't take turns, such as an older version, has MIDI off unless it's the one with the keys, and then the keys are its own for good.

**Sharing takes app versions that can listen to one part of a controller**, and an older one would take `auto:pads` for a device's name and hear nothing. tmusic knows by the app's `--help`: its lines for `--midi` show parts, such as `auto:pads`. When the app with the keys can't, it gets the whole controller, pads and knobs too, and the others have it off. When another app can't, its part stays with the keys. On Windows only one app can open a MIDI device, so there one app always gets all of it.

| Command                             | MIDI goes to                                                                                                                               |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `tmusic band`                       | Keys to tSynth first, pads to tDrums, knobs to tFx, from every device                                                                      |
| `tmusic band piano`                 | tPiano joins the band, and is played first                                                                                                 |
| `tmusic band --midi-keys bass`      | The same, starting on tBass                                                                                                                |
| `tmusic band --midi launchkey`      | The same, only from devices with `launchkey` in their name                                                                                 |
| `tmusic band --midi launchkey:pads` | Only the pads, to tDrums. Parts: keys, pads, knobs, faders, buttons, with +. Taking turns needs the keys and buttons, or `active` for both |
| `tmusic band --midi off`            | No app. `--no-midi` does the same                                                                                                          |
| `tmusic band -- --midi auto`        | Every app at once. It can't be mixed with the flags above                                                                                  |

Parts typed in `--midi` only ever go to an app that can take them. If none of the apps that could play them can, MIDI is off and the summary says why.

What tmusic passes wins over a `midi` setting in an app's own settings file.

An app stops on a flag it doesn't know, and older versions have no `--midi`. So before a jam starts, tmusic reads each app's `--help` and leaves the flag out for one that doesn't list it, and the summary says so. For an app that isn't installed it asks the version npx would run, so npx may fetch it then, even with `--dry-run`. If the usual app for the keys has no `--midi`, the next one in the order that has it plays them.

## In a key

Playing beside a handpan, a harmonica or a flute? Put the whole jam in its scale:

```sh
tmusic key "D celtic"
```

Every app then plays only those notes: a key next to one plays the nearest that fits, on the letters and on a MIDI keyboard. tSynth and tBand change their chords to fit too, and tBand moves its song to the key. The drums stay as they are, and so does what the others have already recorded. It works while a jam plays, and later jams start in it. `tmusic key` alone says which it is, with the harmonicas that have every note, and `tmusic key off` ends it. `--key` sets it for one jam only: `tmusic band --key "C harmonica 2nd"`.

Name it by:

|                                  |                                                                                                                                              |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| A scale                          | `"D celtic"` (or `amara`), `"D kurd"`, `"Am"`, `"E dorian"`, `"G mixolydian"`, `"G minor pentatonic"`, `"A blues"`, `"D hijaz"`, `"E pygmy"` |
| A harmonica                      | `"C harmonica"`, `"A minor harmonica"`, or with the position you play it in: `"C harmonica 2nd"` is G mixolydian                             |
| A flute                          | `"D whistle"`, `"A native american flute"`, `"E bansuri"`, `"C ocarina"`, `"G pan flute"`                                                    |
| Others with a scale of their own | `"C kalimba"`, `"C tongue drum"`, `"D dulcimer"`, `"D koto"`                                                                                 |
| Those that play every note       | `"G ukulele"`, `"D violin"`, `"G guitar"`, `"C recorder"`: the major scale of the key you name                                               |
| Its notes, the main one first    | `"D3 A3 C4 D4 E4 F4 G4 A4 C5"`                                                                                                               |

Handpans vary by maker, so if the name doesn't match yours, list its notes. An instrument tuned to something other than A = 440 Hz still sounds a little off beside the apps, which always play at 440.

Changing the key in a jam takes every app at tSoundKit 0.42 or newer, so update them together.

## Which chord next

```sh
tmusic learn --key "D celtic"
```

Add `guide` to any jam, as in `tmusic piano bass guide`, and [tGuide](https://github.com/gfargo/tGuide) names the chord the apps are playing, loops too. It shows every chord of the key, green for those that go best after it, with the notes in each. Its number keys play them on the app you are playing, and so do a controller's pads: on a Launchkey MK3 they light up in the same colors. The pads go to it before tDrums, and `--midi-pads drums` gives them back. Without a `--key` it guesses one from what you play.

## The window

Inside tmux, the jam opens in a new window of the session you're in. Outside it, tmusic starts a session called `tmusic` and shows it in this terminal.

tFx goes in a column on the right, as narrow as it can draw in, and the other apps share the rest:

```text
┌────────┬────────┬────────┬───────┐
│ tPiano │ tBass  │ tGuide │       │
├────────┴───┬────┴────────┤  tFx  │
│   tSynth   │   tDrums    │       │
└────────────┴─────────────┴───────┘
```

When the window is too narrow for that, tFx goes in a strip along the top. If that doesn't fit either, it goes in the top right corner. `--fx-at side`, `--fx-at top` or `--fx-at corner` picks for it. The corner gives tFx about a third of the top row, with one or two apps beside it and the rest below:

```text
┌─────────┬─────────┬─────────┐
│ tPiano  │  tBass  │   tFx   │
├─────────┴────┬────┴─────────┤
│    tSynth    │    tDrums    │
└──────────────┴──────────────┘
```

Every pane is at least the size its app needs. When the window is too small for that, tmusic starts nothing and says how big it needs to be:

```text
This jam needs a window of at least 101×41, so every app has room to draw, and this one is 120×30. Try fewer apps, or --no-fx, or a bigger window (or a smaller font).
```

`--dry-run` shows where each app would go without starting anything:

```text
$ tmusic band --dry-run
...
Would open the tmux session tmusic (160×47): tFx on the right, the others in 2 rows (2 + 1).
  tDrums     51×23  at 0,0
  tBass      51×23  at 52,0
  tSynth    103×23  at 0,24
  tFx        56×47  at 104,0
```

## Leaving

- `Ctrl+C` in a pane quits that app, and its pane closes.
- `tmusic stop` ends the whole jam: the `tmusic` session, or the window it opened in your own session.
- `tmux kill-session -t tmusic` does the same by hand, and the tmux prefix (`Ctrl+B` unless you moved it) then `&` closes the jam's window.
- Prefix then `D` leaves the jam playing in the background; `tmux attach -t tmusic` comes back to it.

## Again

`tmusic again` starts the last jam again: the same apps, where tFx went, the tempo, who gets MIDI and the flags after `--`. A flag typed with it wins over the one kept, so `tmusic again --no-tmux` prints the last jam's commands instead.

The last jam is kept in `last-jam.json` in tmusic's config folder, the folder the other apps' settings use: `~/.config/tmusic` on Linux, `~/Library/Application Support/tmusic` on macOS and `%APPDATA%\tmusic` on Windows (or `$TSOUNDKIT_CONFIG_DIR/tmusic` when that is set).

## Staying up to date

```sh
tmusic update
```

This lists which of tmusic and the apps have a newer version on npm, asks, then updates each one with the npm of the Node it's installed in. With a few versions of Node, as nvm keeps them, it finds every copy on your PATH, and only those. `--yes` skips the question. It won't update under a running jam, and it leaves copies installed with pnpm, yarn or bun to them, printing the command for each.

You don't have to remember to look. As a jam starts, tmusic asks npm in the background, once a day at most, and when the jam ends or you leave it, one line says what's new:

```text
Updates: tBass 0.19.1 (you have 0.19.0). Run tmusic update
```

An older app still starts in a jam, but leaves out what it doesn't know yet. tmusic says so as the jam starts, and again when it ends:

```
tDrums 0.33.0 is too old to share levels with tFx. Run tmusic update
```

An app you run on its own says the same for itself once a day, and prints how to update when you quit. Nothing updates by itself, and npm only gets a plain request for each package's version. Offline, in CI and with `npx`, nothing is said. `tmusic update off` stops the looking for tmusic and every app, and `tmusic update on` brings it back; `TSOUNDKIT_UPDATES=off` does it for one run.

## Without tmux

When tmux isn't installed, or with `--no-tmux`, tmusic prints the command for each terminal, leader first:

```text
$ tmusic beats --no-tmux
...
Run these, one per terminal:

  1. tdrums --sync --midi auto:pads+active
  2. tsampler --sync --midi auto:active
  3. tfx --sync --midi auto:knobs+faders

Start tDrums first and the others once it's playing: the first app started leads the beat, and the rest follow its tempo.
iTerm2 can open them for you, each in a tab of its own: tmusic drums sampler --open
Ctrl+C in each one quits that app.
```

In a terminal that can open tabs from the command line, `--open` does it for you, leader first:

| Terminal       | How                                                  |
| -------------- | ---------------------------------------------------- |
| kitty          | `kitty @ launch` (needs `allow_remote_control` set)  |
| WezTerm        | `wezterm cli spawn`                                  |
| iTerm2         | osascript (macOS asks once to let it control iTerm2) |
| macOS Terminal | osascript (opens a window for each app)              |

## Options

```text
--tempo, -t     Tempo for the leader to start the beat at, 40-240
--no-fx         Leave tFx out (it joins every jam otherwise)
--fx-at         Where tFx goes: side, top or corner (a third of the top row). auto (default) is the side, or the top when the side doesn't fit
--midi          MIDI devices for the jam: auto (default: every one), off, or part of a device's name, and maybe parts of it, as in launchkey:keys+pads (--no-midi is the same as off)
--midi-keys     The app the keys play first: --midi-keys bass (otherwise piano, synth, bass, band, sampler or drums, the first in the jam)
--midi-pads     The app the drum pads play (otherwise tGuide, tDrums, tSampler or tBand, the first in the jam)
--midi-knobs    The app the knobs and faders move (otherwise tFx)
--key           The scale every app plays in, such as --key "D celtic", or off (see In a key; otherwise the one tmusic key keeps)
--no-tmux       Print one command per terminal instead of using tmux
--open          Open each app in a tab of its own instead: kitty, WezTerm, iTerm2 or macOS Terminal
--dry-run       Say what would start, and where, without starting it
--yes, -y       For tmusic update: don't ask first
```

`TMUSIC_TMUX_SOCKET` puts the jam on a tmux server of its own (`tmux -L <name>`), apart from your other sessions.

## Development

```bash
yarn install
yarn build
yarn test   # the tmux tests run when tmux is installed, each on a server of its own
yarn lint
```

### Screenshots

The pictures in `media/` come from `scripts/screenshots.mjs`. It needs tmux, ffmpeg (and rsvg-convert where ffmpeg can't read SVG), and tDrums, tBass, tSynth and tFx installed; gifsicle, if it's there, makes the GIF smaller.

```bash
yarn build
node scripts/screenshots.mjs        # every scene
node scripts/screenshots.mjs band   # or just one: band, list
```

It runs `tmusic band` on a tmux server of its own, attached inside a 160×48 pane of a second, private tmux, presses play and a tune on the apps, then draws that pane, borders and all, with tSoundKit's shots engine (`@gfargo/tsoundkit/shots`): `tmusic-band.svg`, `tmusic-band@2x.png` and `tmusic-band.gif`. Nothing plays aloud (the apps stream to a silent stand-in for SoX), each scene gets a home and runtime folder of its own so your settings and any jam you have running are left alone, and only the tmux servers and apps it started are stopped.

## License

MIT
