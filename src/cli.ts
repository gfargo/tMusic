import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import process from 'node:process'
import { readFlags } from '@gfargo/tsoundkit/cli'
import { syncAddress } from '@gfargo/tsoundkit/sync'
import meow from 'meow'
import { splitAtDashes } from './args.js'
import { whichOnPath } from './commands.js'
import { FLAGS, LAUNCH, MAX_TEMPO, MIN_TEMPO } from './flags.js'
import {
  againJam,
  listText,
  startJam,
  stopJam,
  type ExitCode,
  type JamDeps,
  type JamRequest,
} from './jam.js'
import type { FxPlace } from './layout.js'
import { lastJamPath } from './last.js'
import { SESSION, systemTmux, Tmux } from './tmux.js'
import { findInstalled } from './older.js'
import { systemUpdateDeps, updateCommandLine, watchUpdates } from './updates.js'
import { jamKey, keyCommand } from './key.js'
import { lightsCommand } from './lights.js'
import { PRESETS } from './lineup.js'
import { askMidi, MIDI_OFF } from './midi.js'

const { own, passThrough } = splitAtDashes(process.argv.slice(2))

const help = `
  Usage
    $ tmusic <apps or a preset> [-- flags for every app]
    $ tmusic list               The presets and the apps
    $ tmusic again              Start the last jam again, as it was
    $ tmusic stop               End the jam running in tmux
    $ tmusic key <scale>|off    Keep every app in one scale, now and in later
                                jams (see Key)
    $ tmusic lights on|off      Let the apps use a controller's screen and
                                pad lights, or not (see MIDI)
    $ tmusic update             Update tmusic and the apps, asking first
    $ tmusic update on|off      Look for newer versions once a day, or not

  Apps
    drums, piano, bass, band, sampler, synth and fx, or their commands
    (tdrums, tpiano, ...). Each runs its installed command if it's on your
    PATH, otherwise the latest version with npx. Name one twice to play two
    of it: tmusic drums piano piano has tPiano and tPiano 2, each with its
    own loop, fader and row in tFx. --midi-keys piano-2 picks the second.

  Presets
${PRESETS.map((preset) => `    ${preset.name.padEnd(8)}${preset.apps.join(' + ')} + fx`).join('\n')}

  Options
    --tempo, -t     Tempo for the leader to start the beat at, ${MIN_TEMPO}-${MAX_TEMPO}
    --no-fx         Leave tFx out (it joins every jam otherwise)
    --fx-at         Where tFx goes: side, top or corner (a third of the top
                    row). auto (default) is the side, or the top when the
                    side doesn't fit
    --midi          MIDI devices for the jam: auto (default: every one), off, or
                    part of a device's name, such as --midi launchkey. Add
                    parts to listen to only those: --midi launchkey:keys+pads.
                    --no-midi is the same as --midi off
    --midi-keys     The app the keys play first, such as --midi-keys bass (see
                    MIDI)
    --midi-pads     The app the drum pads play
    --midi-knobs    The app the knobs and faders move
    --key           The scale for this jam, such as --key "D celtic", or off
                    (see Key)
    --no-tmux       Print one command per terminal instead of using tmux
    --open          Open each app in a tab of its own instead: kitty,
                    WezTerm, iTerm2 or macOS Terminal
    --dry-run       Say what would start, and where, without starting it
    --yes, -y       For tmusic update: don't ask first

  In time
    Every app that has --sync starts with it, and the first one named
    leads the beat: the others wait for it, then follow its tempo. Flags
    after -- go to every app, and --tempo after -- goes to the leader:
      $ tmusic band -- --tempo 110 --output sox

  MIDI
    Your MIDI controller is shared out, so a key never plays two apps at
    once. The keys play one app at a time. Device Select and Device Lock
    switch to the one before and after, or the track buttons on a controller
    without those. The first is the first of these in the jam: piano, synth,
    bass, band, sampler, drums. Play, stop, record and loop work the app
    being played, and stop twice stops them all. The pads go to tDrums,
    without it tSampler or tBand, and the knobs and faders to tFx.

    Turns take apps whose own --help shows auto:active for --midi. An older
    version doesn't, so --midi-keys gives it the keys for good.

    Sharing takes apps whose own --help shows parts for --midi, such as
    auto:pads. Until the app with the keys does, it gets the whole
    controller, as it does on Windows, where only one app can open it. An
    app whose version has no --midi starts without it. --midi after --
    gives every app the same devices instead:
      $ tmusic band --midi-keys bass
      $ tmusic band --midi launchkey:pads
      $ tmusic band -- --midi auto

    A Launchkey MK3 shows the app being played on its screen and colors its
    pads. tmusic lights off leaves it alone, such as for a DAW.

  Key
    In a key, every app plays only its notes: a key next to one plays the
    nearest that fits, so whatever you play goes with the instrument beside
    you. Drums stay as they are. Name it by
      a scale        "D celtic" (or amara), "D kurd", "Am", "E dorian",
                     "G minor pentatonic", "A blues", "D hijaz"
      an instrument  "C harmonica", "C harmonica 2nd" (played in 2nd
                     position), "D whistle", "A native american flute",
                     "C kalimba", "D dulcimer", "G ukulele"
      its notes      "D3 A3 C4 D4 E4 F4 G4", the main one first
      $ tmusic key "D celtic"
      $ tmusic band --key "C harmonica 2nd"
      $ tmusic key off

  tmux
    In tmux, the jam opens in a new window; otherwise in a new session
    called tmusic. Each app gets a pane at least as big as it needs.
    Without tmux, tmusic prints the commands to run instead.

  Leaving
    Ctrl+C in a pane quits that app. tmusic stop, or tmux kill-session -t
    tmusic, ends the whole jam. The tmux prefix (Ctrl+B) then D leaves it
    playing, and tmux attach -t tmusic goes back to it.

  Examples
    $ tmusic band
    $ tmusic drums bass --tempo 96
    $ tmusic keys --no-fx
    $ npx @gfargo/tmusic beats
`

const cli = readFlags(
  () =>
    meow(help, {
      importMeta: import.meta,
      argv: own,
      flags: FLAGS,
      booleanDefault: undefined,
    }),
  LAUNCH
)

const { flags } = cli
const [command, ...rest] = cli.input

const prepareSync = async (): Promise<'free' | 'playing'> => {
  const address = syncAddress()
  if (process.platform !== 'win32' && !fs.existsSync(address)) {
    return 'free'
  }

  return new Promise((resolve) => {
    const socket = net.connect(address)
    socket.once('connect', () => {
      socket.destroy()
      resolve('playing')
    })
    socket.once('error', (error: NodeJS.ErrnoException) => {
      // A leader that crashed leaves its socket behind. The followers wait
      // for the socket, so clear it for the new leader to make.
      if (error.code === 'ECONNREFUSED' && process.platform !== 'win32') {
        try {
          if (fs.lstatSync(address).isSocket()) {
            fs.unlinkSync(address)
          }
        } catch {}
      }

      resolve('free')
    })
  })
}

// A tmux server of its own (tmux -L), to keep a jam apart from your others.
const socketName = process.env['TMUSIC_TMUX_SOCKET'] ?? ''
const socket = socketName === '' ? undefined : socketName

const afterwards: string[] = []

const deps: JamDeps = {
  out(text) {
    console.log(text)
  },
  error(text) {
    console.error(text)
  },
  which: whichOnPath(),
  tmux: new Tmux(systemTmux(socket === undefined ? {} : { socket })),
  // On a server of its own, TMUX names another server's session.
  inside: socket === undefined && (process.env['TMUX'] ?? '') !== '',
  ...(process.stdout.isTTY && {
    terminalSize: {
      columns: process.stdout.columns,
      rows: process.stdout.rows,
    },
  }),
  interactive: process.stdin.isTTY && process.stdout.isTTY,
  lastFile: lastJamPath(),
  syncAddress: syncAddress(),
  keptKey: jamKey(undefined),
  prepareSync,
  askMidi,
  findInstalled: (app) => findInstalled(app, whichOnPath()),
  sayAfter(text) {
    afterwards.push(text)
  },
  platform: process.platform,
  runCommand: (argv) =>
    spawnSync(argv[0]!, argv.slice(1), { stdio: 'inherit' }).status ?? 1,
  environment: process.env,
}

const request = (words: readonly string[]): JamRequest => ({
  words,
  ...(flags.fx !== undefined && { fx: flags.fx }),
  ...(flags.tmux !== undefined && { tmux: flags.tmux }),
  ...(flags.open !== undefined && { open: flags.open }),
  ...(flags.fxAt !== undefined && { fxAt: flags.fxAt as FxPlace }),
  ...(flags.tempo !== undefined && { tempo: String(flags.tempo) }),
  // `--no-midi`, by the pattern of `--no-fx`, reads as false.
  ...(flags.midi !== undefined && {
    midi: (flags.midi as string | false) === false ? MIDI_OFF : flags.midi,
  }),
  ...(typeof flags.midiKeys === 'string' && { midiKeys: flags.midiKeys }),
  ...(typeof flags.midiPads === 'string' && { midiPads: flags.midiPads }),
  ...(typeof flags.midiKnobs === 'string' && { midiKnobs: flags.midiKnobs }),
  ...(flags.key !== undefined && { key: flags.key }),
  passThrough,
  dryRun: flags.dryRun === true,
})

const noArguments = (name: string): boolean => {
  if (rest.length > 0 || passThrough.length > 0) {
    console.error(`tmusic ${name} takes nothing after it`)
    process.exitCode = 2
    return false
  }

  return true
}

/**
Start a jam, and once it's over or left, say what has a newer version.
*/
const play = async (start: () => Promise<ExitCode>): Promise<ExitCode> => {
  if (flags.dryRun === true) {
    return start()
  }

  const sayUpdates = watchUpdates(deps.out)
  const status = await start()
  for (const text of afterwards) {
    deps.out(text)
  }

  sayUpdates()
  return status
}

switch (command) {
  case undefined: {
    cli.showHelp(0)
    break
  }

  case 'list': {
    if (noArguments('list')) {
      console.log(listText())
    }

    break
  }

  case 'stop': {
    if (noArguments('stop')) {
      process.exitCode = stopJam(deps)
    }

    break
  }

  case 'key': {
    if (passThrough.length > 0) {
      console.error('tmusic key takes no flags after --')
      process.exitCode = 2
      break
    }

    const { text, status } = await keyCommand(rest)
    if (status === 0) {
      console.log(text)
    } else {
      console.error(text)
    }

    process.exitCode = status
    break
  }

  case 'lights': {
    if (passThrough.length > 0) {
      console.error('tmusic lights takes no flags after --')
      process.exitCode = 2
      break
    }

    const { text, status } = lightsCommand(rest)
    if (status === 0) {
      console.log(text)
    } else {
      console.error(text)
    }

    process.exitCode = status
    break
  }

  case 'update': {
    if (passThrough.length > 0) {
      console.error('tmusic update takes no flags after --')
      process.exitCode = 2
      break
    }

    process.exitCode = await updateCommandLine(
      rest,
      { yes: flags.yes === true },
      systemUpdateDeps(() => deps.tmux.hasSession(SESSION))
    )
    break
  }

  case 'again': {
    process.exitCode = await play(async () => againJam(request(rest), deps))
    break
  }

  default: {
    process.exitCode = await play(async () =>
      startJam(request(cli.input), deps)
    )
  }
}
