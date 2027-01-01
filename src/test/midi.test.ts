import fs from 'node:fs'
import path from 'node:path'
import test from 'ava'
import { againJam, startJam, type JamRequest } from '../jam.js'
import { readLastJam } from '../last.js'
import { askMidi, readMidi, readMidiHelp } from '../midi.js'
import { fakeDeps, fakeTmux, temporaryFolder } from './fakes.js'

const ALL = [
  'tdrums',
  'tpiano',
  'tbass',
  'tband',
  'tsampler',
  'tsynth',
  'tguide',
  'tfx',
]

/**
Start a jam without tmux, with every app installed, and read back the
commands it prints and what it says of MIDI.
*/
const printed = async (
  words: string[],
  more: Partial<JamRequest> = {},
  {
    midi = ALL,
    parts = [] as string[],
    active = [] as string[],
    mixer = [] as string[],
    windows = false,
  } = {}
) => {
  const fake = fakeDeps({ installed: ALL, midi, parts, active, mixer, windows })
  const code = await startJam(
    { words, passThrough: [], tmux: false, ...more },
    fake.deps
  )
  const lines = fake.out.join('\n').split('\n')
  return {
    ...fake,
    code,
    commands: lines
      .filter((line) => /^ {2}\d\. /v.test(line))
      .map((line) => line.slice(5)),
    midi: lines.filter(
      (line) => /midi|controller/iv.test(line) && !/^ {2}\d/v.test(line)
    ),
  }
}

test('one app plays the keys, and the others have MIDI off', async (t) => {
  const { commands, midi } = await printed(['band'])
  t.deepEqual(commands, [
    'tdrums --sync --midi off',
    'tbass --sync --midi off',
    'tsynth --sync --midi auto',
    'tfx --sync --midi off',
  ])
  t.deepEqual(midi, [
    '  MIDI: tSynth plays every MIDI device, and the other apps have it off. --midi-keys picks another app',
  ])
})

test('who plays the keys in each preset, and in jams of one', async (t) => {
  for (const [words, bin] of [
    [['band'], 'tsynth'],
    [['rhythm'], 'tbass'],
    [['keys'], 'tpiano'],
    [['beats'], 'tsampler'],
    [['live'], 'tpiano'],
    [['learn'], 'tpiano'],
    [['drums'], 'tdrums'],
    [['tband'], 'tband'],
  ] as const) {
    // eslint-disable-next-line no-await-in-loop
    const { commands } = await printed([...words])
    t.is(commands.filter((line) => line.includes('--midi auto')).length, 1)
    t.true(
      commands.some(
        (line) => line.startsWith(bin) && line.includes('--midi auto')
      ),
      words.join(' ')
    )
  }
})

test('--midi-keys picks the app, and --midi the devices', async (t) => {
  const { commands, midi } = await printed(['band'], {
    midiKeys: 'tBass',
    midi: 'Launchkey 49',
  })
  t.deepEqual(commands, [
    'tdrums --sync --midi off',
    "tbass --sync --midi 'Launchkey 49'",
    'tsynth --sync --midi off',
    'tfx --sync --midi off',
  ])
  t.deepEqual(midi, [
    '  MIDI: tBass plays MIDI devices with "Launchkey 49" in their name, and the other apps have it off',
  ])
})

test('--midi off turns it off for every app', async (t) => {
  const { commands, midi } = await printed(['rhythm'], { midi: 'OFF' })
  t.true(commands.every((line) => line.endsWith('--midi off')))
  t.deepEqual(midi, ['  MIDI: off for the whole jam'])
})

test('--midi after -- goes to every app, once', async (t) => {
  const { commands, midi } = await printed(['rhythm'], {
    passThrough: ['--midi=auto', '--output', 'sox', '--midi', 'keystep'],
  })
  t.deepEqual(commands, [
    'tdrums --sync --midi keystep --output sox',
    'tbass --sync --midi keystep --output sox',
    'tfx --sync --midi keystep --output sox',
  ])
  t.deepEqual(midi, [
    '  MIDI: tDrums, tBass and tFx all listen to MIDI devices with "keystep" in their name (--midi after --)',
  ])
})

test('what cannot be met is refused before anything is asked or started', async (t) => {
  for (const [more, problem] of [
    [
      { midi: 'off', passThrough: ['--midi', 'auto'] },
      /can't be used with --midi before it/v,
    ],
    [
      { midiKeys: 'bass', passThrough: ['--midi', 'auto'] },
      /can't be used with --midi-keys before it/v,
    ],
    [{ passThrough: ['--midi'] }, /must be auto, off or part of/v],
    [{ midi: '' }, /must be auto, off or part of/v],
    [
      { midiKeys: 'piano' },
      /\(drums, bass, synth\): tPiano isn't in this jam/v,
    ],
    [{ midiKeys: 'kazoo' }, /there's no app called kazoo/v],
    [{ midiKeys: 'fx' }, /tFx has no keys to play/v],
  ] as const) {
    // eslint-disable-next-line no-await-in-loop
    const { code, out, errors, deps } = await printed(['band'], more)
    t.is(code, 2)
    t.deepEqual(out, [])
    t.regex(errors.join('\n'), problem)
    t.false(fs.existsSync(deps.lastFile))
  }
})

test('an app without --midi is not given it, and the next one plays', async (t) => {
  const { commands, midi } = await printed(
    ['band'],
    {},
    { midi: ['tbass', 'tfx'] }
  )
  t.deepEqual(commands, [
    'tdrums --sync',
    'tbass --sync --midi auto',
    'tsynth --sync',
    'tfx --sync --midi off',
  ])
  t.deepEqual(midi, [
    '  MIDI: tBass plays every MIDI device, and the other apps have it off. --midi-keys picks another app',
    '  (tDrums and tSynth have no --midi in this version, so they start without it)',
  ])
})

test('no app with --midi: a jam as before, even with --midi after --', async (t) => {
  for (const passThrough of [[], ['--midi', 'auto']]) {
    // eslint-disable-next-line no-await-in-loop
    const { code, commands, midi } = await printed(
      ['rhythm'],
      { passThrough },
      { midi: [] }
    )
    t.is(code, 0)
    t.deepEqual(commands, ['tdrums --sync', 'tbass --sync', 'tfx --sync'])
    t.deepEqual(midi, [
      '  MIDI: no app here is known to take --midi, so none is given it',
    ])
  }
})

test('an app picked for the keys that has no --midi is not replaced', async (t) => {
  const { commands, midi } = await printed(
    ['rhythm'],
    { midiKeys: 'bass' },
    {
      midi: ['tdrums'],
    }
  )
  t.deepEqual(commands, [
    'tdrums --sync --midi off',
    'tbass --sync',
    'tfx --sync',
  ])
  t.is(
    midi[0],
    "  MIDI: off, as tBass was picked for the keys and isn't known to take --midi"
  )
})

test('an app that cannot be asked starts without --midi, and that is said', async (t) => {
  const { deps, out } = fakeDeps({ installed: ALL })
  await startJam(
    { words: ['rhythm'], passThrough: [], tmux: false },
    {
      ...deps,
      askMidi: async ([bin]) =>
        bin?.endsWith('/tbass') ? undefined : 'devices',
    }
  )
  const text = out.join('\n')
  t.true(text.includes('2. tbass --sync\n'))
  t.true(text.includes('1. tdrums --sync --midi auto\n'))
  t.true(text.includes("(couldn't tell whether tBass takes --midi"))
})

test('the panes and --dry-run get it too', async (t) => {
  const tmux = fakeTmux()
  const { deps } = fakeDeps({ installed: ALL, midi: ALL, tmux })
  t.is(await startJam({ words: ['drums'], passThrough: [] }, deps), 0)
  const made = tmux.calls.find((call) => call[0] === 'new-session')!
  t.true(made.at(-1)!.startsWith('/usr/local/bin/tdrums --sync --midi auto\n'))

  const dry = await printed(['band'], { tmux: true, dryRun: true })
  t.true(dry.out.join('\n').includes('MIDI: tSynth plays every MIDI device'))
})

const again = async (
  first: Partial<JamRequest>,
  typed: Partial<JamRequest> = {}
) => {
  const { deps } = await printed(['band'], first)
  const second = fakeDeps({
    installed: ALL,
    midi: ALL,
    lastFile: deps.lastFile,
  })
  const code = await againJam(
    { words: [], passThrough: [], ...typed },
    second.deps
  )
  if (code !== 0) {
    throw new Error(`tmusic again stopped with ${code}`)
  }

  const kept = readLastJam(deps.lastFile)
  return { line: second.out[0], kept: kept.ok ? kept.jam : undefined }
}

test('again keeps the choice', async (t) => {
  const { line, kept } = await again({ midi: 'Launchkey 49', midiKeys: 'bass' })
  t.is(
    line,
    "Again: tmusic drums bass synth --midi 'Launchkey 49' --midi-keys bass --no-tmux"
  )
  t.like(kept, { midi: 'Launchkey 49', midiKeys: 'bass' })

  const everyApp = await again({ passThrough: ['--midi', 'auto'] })
  t.is(everyApp.line, 'Again: tmusic drums bass synth --no-tmux -- --midi auto')
})

test('again takes MIDI typed now over the choice kept', async (t) => {
  const line = async (
    first: Partial<JamRequest>,
    typed: Partial<JamRequest>
  ) => {
    const result = await again(first, typed)
    return result.line!.replace('Again: tmusic drums bass synth', '').trim()
  }

  t.is(
    await line({ midiKeys: 'bass' }, { midi: 'off' }),
    '--midi off --midi-keys bass --no-tmux'
  )
  t.is(
    await line({ midi: 'off' }, { midiKeys: 'bass' }),
    '--midi-keys bass --no-tmux'
  )
  t.is(
    await line({ midiKeys: 'bass' }, { passThrough: ['--midi', 'auto'] }),
    '--no-tmux -- --midi auto'
  )
  t.is(
    await line(
      { passThrough: ['--midi', 'auto', '--output', 'sox'] },
      { midi: 'off' }
    ),
    '--midi off --no-tmux -- --output sox'
  )
})

test('an app is asked by its help', async (t) => {
  t.is(
    readMidiHelp('  Options\n    --sync   In time\n    --midi   Keyboards'),
    'devices'
  )
  t.is(readMidiHelp('--midi <device>'), 'devices')
  t.is(readMidiHelp('    --midi-file   Save here'), 'none')
  t.is(
    readMidiHelp('    --export   Save as MIDI, like --midi elsewhere'),
    'none'
  )

  const folder = temporaryFolder()
  const app = (name: string, script: string): string => {
    const file = path.join(folder, name)
    fs.writeFileSync(file, `#!/bin/sh\n${script}\n`, { mode: 0o755 })
    return file
  }

  const newer = app('newer', '[ "$1" = --help ] && echo "  --midi  Devices"')
  t.is(await askMidi([newer], 'installed'), 'devices')
  t.is(await askMidi([app('older', 'echo "  --sync"')], 'installed'), 'none')
  t.is(
    await askMidi([app('broken', 'echo "  --midi"; exit 1')], 'installed'),
    undefined
  )
  t.is(await askMidi([path.join(folder, 'gone')], 'installed'), undefined)

  // Stopped, it leaves a child with the output open, as npx can.
  const stuck = app('stuck', 'sleep 8 &\nexec sleep 8')
  const from = Date.now()
  t.is(await askMidi([stuck], 'npx', 0.2), undefined)
  t.true(Date.now() - from < 6000)
})

/**
The same, with every app able to listen to parts of a controller, or only
the ones named; the rest take whole devices.
*/
const shared = async (
  words: string[],
  more: Partial<JamRequest> = {},
  parts: string[] = ALL,
  windows = false
) => printed(words, more, { parts, windows })

test('the keys, pads and knobs go to an app each', async (t) => {
  const { commands, midi } = await shared(['band'])
  t.deepEqual(commands, [
    'tdrums --sync --midi auto:pads',
    'tbass --sync --midi off',
    'tsynth --sync --midi auto:keys',
    'tfx --sync --midi auto:knobs+faders+buttons',
  ])
  t.deepEqual(midi, [
    '  MIDI: from every MIDI device, the keys go to tSynth; the pads to tDrums; the knobs, faders and buttons to tFx, and the other apps have it off. --midi-keys, --midi-pads and --midi-knobs pick other apps',
  ])
})

test('a part with no app of its own stays with the keys', async (t) => {
  const values = async (words: string[], more: Partial<JamRequest> = {}) => {
    const { commands } = await shared(words, more)
    return commands.map((line) => line.replaceAll(/ --sync| --midi/gv, ''))
  }

  t.deepEqual(await values(['keys']), [
    'tpiano auto:keys+pads',
    'tsynth off',
    'tfx auto:knobs+faders+buttons',
  ])
  t.deepEqual(await values(['keys'], { fx: false }), [
    'tpiano auto',
    'tsynth off',
  ])
  t.deepEqual(await values(['drums']), [
    'tdrums auto:keys+pads',
    'tfx auto:knobs+faders+buttons',
  ])
  t.deepEqual(await values(['beats']), [
    'tdrums auto:pads',
    'tsampler auto:keys',
    'tfx auto:knobs+faders+buttons',
  ])
  t.deepEqual(await values(['synth', 'sampler'], { fx: false }), [
    'tsynth auto:keys+knobs+faders+buttons',
    'tsampler auto:pads',
  ])
})

test('each part goes to the app picked for it', async (t) => {
  const { commands, midi } = await shared(['band'], {
    midi: 'Launchkey 49',
    midiKeys: 'bass',
    midiPads: 'synth',
    midiKnobs: 'tBass',
  })
  t.deepEqual(commands, [
    'tdrums --sync --midi off',
    "tbass --sync --midi 'Launchkey 49:keys+knobs+faders+buttons'",
    "tsynth --sync --midi 'Launchkey 49:pads'",
    'tfx --sync --midi off',
  ])
  t.is(midi.length, 1)

  for (const [more, problem] of [
    [{ midiPads: 'fx' }, /--midi-pads must .*: tFx has no pads to play/v],
    [{ midiPads: 'piano' }, /tPiano isn't in this jam/v],
    [{ midiKnobs: 'kazoo' }, /\(drums, bass, synth, fx\): there's no app/v],
    [{ midiKnobs: 'fx', fx: false }, /tFx isn't in this jam/v],
    [
      { midiPads: 'drums', passThrough: ['--midi', 'auto'] },
      /can't be used with --midi-pads before it/v,
    ],
    [{ midi: 'auto:drums' }, /can only listen to keys, pads, .* auto:drums/v],
  ] as const) {
    // eslint-disable-next-line no-await-in-loop
    const { code, errors } = await shared(['band'], more)
    t.is(code, 2)
    t.regex(errors.join('\n'), problem)
  }
})

test('parts never go to an app that would read them as a name', async (t) => {
  // The app with the keys can't leave the pads alone, so no one else plays.
  const keys = await shared(['band'], {}, ['tdrums', 'tfx'])
  t.deepEqual(keys.commands, [
    'tdrums --sync --midi off',
    'tbass --sync --midi off',
    'tsynth --sync --midi auto',
    'tfx --sync --midi off',
  ])
  t.deepEqual(keys.midi.slice(1), [
    "  (tSynth can't listen to only part of a controller in this version, so tSynth gets the pads and knobs)",
  ])

  const pads = await shared(['band'], { midiPads: 'drums' }, ['tsynth', 'tfx'])
  t.deepEqual(pads.commands, [
    'tdrums --sync --midi off',
    'tbass --sync --midi off',
    'tsynth --sync --midi auto:keys+pads',
    'tfx --sync --midi auto:knobs+faders+buttons',
  ])
  t.is(
    pads.midi[1],
    "  (--midi-pads drums can't be met: tDrums can't listen to only part of a controller in this version, so tSynth gets the pads)"
  )
})

test('parts typed in --midi are all the jam listens to', async (t) => {
  const { commands, midi } = await shared(['band'], {
    midi: 'launchkey:Pads+knobs',
    midiKeys: 'bass',
  })
  t.deepEqual(commands, [
    'tdrums --sync --midi launchkey:pads',
    'tbass --sync --midi off',
    'tsynth --sync --midi off',
    'tfx --sync --midi launchkey:knobs',
  ])
  t.true(
    midi.includes(
      '  (--midi-keys goes unused, as --midi launchkey:pads+knobs leaves the keys out)'
    )
  )

  // An app that can take them plays them, whoever else can't.
  const some = await shared(['band'], { midi: ':keys' }, ['tbass'])
  t.is(some.commands[1], 'tbass --sync --midi auto:keys')
  t.is(some.commands[2], 'tsynth --sync --midi off')

  const none = await shared(['band'], { midi: 'auto:pads' }, [])
  t.true(none.commands.every((line) => line.endsWith('--midi off')))
  t.regex(none.midi[0]!, /off, as no app here that could play them/v)

  // One picked by name isn't replaced, and the summary names it.
  const picked = await shared(
    ['band'],
    { midi: 'auto:keys', midiKeys: 'bass' },
    ['tsynth']
  )
  t.true(picked.commands.every((line) => line.endsWith('--midi off')))
  t.is(
    picked.midi[1],
    "  (--midi-keys bass can't be met: tBass can't listen to only part of a controller in this version, so no app gets the keys)"
  )

  // Every part is the whole controller, which needs no splitting.
  const all = await shared(
    ['band'],
    { midi: 'auto:keys+pads+knobs+faders+buttons' },
    []
  )
  t.is(all.commands[2], 'tsynth --sync --midi auto')
})

test('parts after -- go to every app that can take them', async (t) => {
  const { commands, midi } = await shared(
    ['rhythm'],
    { passThrough: ['--midi', 'auto:keys'] },
    ['tbass']
  )
  t.deepEqual(commands, [
    'tdrums --sync --midi off',
    'tbass --sync --midi auto:keys',
    'tfx --sync --midi off',
  ])
  t.regex(midi[0]!, /tBass listens to the keys of every MIDI device/v)
})

test('on Windows one app gets it all, as only one can open a device', async (t) => {
  const { commands, midi } = await shared(['band'], {}, ALL, true)
  t.deepEqual(commands, [
    'tdrums --sync --midi off',
    'tbass --sync --midi off',
    'tsynth --sync --midi auto',
    'tfx --sync --midi off',
  ])
  t.is(midi.length, 1)

  const pads = await shared(
    ['band'],
    { midi: 'auto:pads+knobs', midiKnobs: 'fx' },
    ALL,
    true
  )
  t.is(pads.commands[0], 'tdrums --sync --midi auto:pads+knobs')
  t.is(pads.commands.filter((line) => line.endsWith(' off')).length, 3)
  t.is(
    pads.midi[1],
    "  (--midi-knobs fx can't be met: only one app can open a MIDI device on Windows, so tDrums gets the knobs)"
  )
})

test('again keeps the apps picked, and a new pick beats what --midi left out', async (t) => {
  const kept = await again({
    midi: 'auto:pads',
    midiPads: 'synth',
    midiKnobs: 'fx',
  })
  t.is(
    kept.line,
    'Again: tmusic drums bass synth --midi auto:pads --midi-pads synth --midi-knobs fx --no-tmux'
  )
  t.like(kept.kept, { midi: 'auto:pads', midiPads: 'synth', midiKnobs: 'fx' })

  const picked = await again({ midi: 'launchkey:pads' }, { midiKeys: 'bass' })
  t.is(
    picked.line,
    'Again: tmusic drums bass synth --midi launchkey --midi-keys bass --no-tmux'
  )
})

test('a setting is read as the apps read it', (t) => {
  t.deepEqual(readMidi('OFF'), { device: 'off' })
  t.deepEqual(readMidi('off:pads'), { device: 'off' })
  t.deepEqual(readMidi('AUTO:pads+KEYS'), {
    device: 'auto',
    only: ['keys', 'pads'],
  })
  // ALSA's names have colons of their own.
  for (const name of [
    'Launchkey MK3 49:Launchkey MK3 49 MIDI 1 24:0',
    'launchkey:pads+lights',
    'launchkey:',
  ]) {
    t.deepEqual(readMidi(name), { device: name })
  }
})

test('help shows parts only in the lines of --midi itself', (t) => {
  t.is(
    readMidiHelp(
      '    --midi   Devices: auto, off or a name, and\n             parts of it, as in\n             --midi auto:pads\n    --mute   Quiet'
    ),
    'parts'
  )
  t.is(
    readMidiHelp('    --midi   Devices\n    --other  Not --midi auto:pads'),
    'devices'
  )
  t.is(readMidiHelp('  --midi  Devices\n\n  Or auto:pads'), 'devices')
})

/**
The apps that take turns, as they do from the versions with `auto:active`.
*/
const TURNS = ['tdrums', 'tpiano', 'tbass', 'tband', 'tsynth']

const turnValues = async (
  words: string[],
  more?: Partial<JamRequest>,
  active?: string[]
) => {
  const { values } = await inTurn(words, more, active)
  return values
}

const inTurn = async (
  words: string[],
  more: Partial<JamRequest> = {},
  active = TURNS
) => {
  const { commands, midi } = await printed(words, more, { parts: ALL, active })
  return {
    midi,
    values: commands.map((line) => line.replaceAll(/ --sync| --midi/gv, '')),
  }
}

test('the apps take turns at the keys and buttons', async (t) => {
  const { values, midi } = await inTurn(['band'])
  t.deepEqual(values, [
    'tdrums auto:pads+active',
    'tbass auto:active',
    'tsynth auto:active',
    'tfx auto:knobs+faders',
  ])
  t.deepEqual(midi, [
    '  MIDI: from every MIDI device, the keys and buttons go to tSynth first, and the device or track buttons switch between tSynth, tDrums and tBass; the pads to tDrums; the knobs and faders to tFx. --midi-keys picks who is first, --midi-pads and --midi-knobs who gets those',
  ])
})

test('the app picked for the keys is told that it is first', async (t) => {
  const { values, midi } = await inTurn(['band', 'piano'], {
    midi: 'Launchkey 49',
    midiKeys: 'bass',
  })
  t.deepEqual(values, [
    "tdrums 'Launchkey 49:pads+active'",
    "TSOUNDKIT_ACTIVE=tbass tbass 'Launchkey 49:active'",
    "tsynth 'Launchkey 49:active'",
    "tpiano 'Launchkey 49:active'",
    "tfx 'Launchkey 49:knobs+faders'",
  ])
  t.true(midi[0]!.includes('go to tBass first'))
  // Picking the one that would be first anyway says nothing.
  const usual = await inTurn(['band'], { midiKeys: 'synth' })
  t.is(usual.values[2], 'tsynth auto:active')
})

test('one app that takes turns, alone, has the buttons for good', async (t) => {
  t.deepEqual(await turnValues(['synth']), [
    'tsynth auto:keys+pads+buttons',
    'tfx auto:knobs+faders',
  ])
  // An older sampler doesn't, so the buttons work the drums.
  t.deepEqual(await turnValues(['beats']), [
    'tdrums auto:pads+buttons',
    'tsampler auto:keys',
    'tfx auto:knobs+faders',
  ])
  // An older version is left out of it.
  t.deepEqual(await turnValues(['band'], {}, ['tdrums', 'tsynth']), [
    'tdrums auto:pads+active',
    'tbass off',
    'tsynth auto:active',
    'tfx auto:knobs+faders',
  ])
})

test('tGuide has the pads, and plays on an app that is in turn', async (t) => {
  const guided = async (words: string[], more: Partial<JamRequest> = {}) => {
    const { commands, midi } = await printed(words, more, {
      parts: ['tguide', 'tfx'],
      active: ['tdrums', 'tpiano', 'tbass'],
    })
    return { commands, midi: midi.join('\n') }
  }

  // One app alone has to be in turn too, to be the one its chords play on.
  const alone = await guided(['piano', 'guide'], { fx: false })
  t.deepEqual(alone.commands, [
    'tpiano --sync --midi auto:knobs+faders+active',
    'tguide --sync --midi auto:pads',
  ])
  t.regex(
    alone.midi,
    /the keys and buttons go to tPiano; .*the pads to tGuide/v
  )

  const { commands } = await guided(['drums', 'bass', 'guide'])
  t.deepEqual(commands, [
    'tdrums --sync --midi auto:active',
    'tbass --sync --midi auto:active',
    'tguide --sync --midi auto:pads',
    'tfx --sync --midi auto:knobs+faders',
  ])

  const back = await guided(['drums', 'guide'], {
    midiPads: 'drums',
    fx: false,
  })
  t.deepEqual(back.commands, [
    'tdrums --sync --midi auto:pads+knobs+faders+active',
    'tguide --sync --midi off',
  ])
})

test('tGuide has no keys and no knobs to pick it for', async (t) => {
  const { code, errors } = await printed(['learn'], { midiKeys: 'guide' })
  t.not(code, 0)
  t.regex(errors.join('\n'), /\(piano, bass\): tGuide has no keys to play/v)
})

test('no turns without the keys and the buttons', async (t) => {
  t.deepEqual(await turnValues(['band'], { midi: 'launchkey:keys+pads' }), [
    'tdrums launchkey:pads',
    'tbass off',
    'tsynth launchkey:keys',
    'tfx off',
  ])
  t.deepEqual(await turnValues(['band'], { midi: 'launchkey:active' }), [
    'tdrums launchkey:active',
    'tbass launchkey:active',
    'tsynth launchkey:active',
    'tfx off',
  ])
  const { commands } = await printed(
    ['band'],
    { midiKeys: 'bass' },
    { parts: ALL, active: TURNS, windows: true }
  )
  t.deepEqual(
    commands.map((line) => line.split(' ').at(-1)),
    ['off', 'auto', 'off', 'off']
  )
})

test('knobs picked for an app do not take the buttons along', async (t) => {
  const { values, midi } = await inTurn(['band'], { midiKnobs: 'bass' })
  t.deepEqual(values, [
    'tdrums auto:pads+active',
    'tbass auto:knobs+faders+active',
    'tsynth auto:active',
    'tfx off',
  ])
  t.is(midi.length, 1)
})

test('help that shows active is an app that takes turns', (t) => {
  t.is(readMidiHelp('  --midi  auto, or auto:keys, or auto:active'), 'active')
  t.is(readMidiHelp('  --midi  auto:pads+active'), 'active')
  t.is(readMidiHelp('  --midi  auto:keys, while active'), 'parts')
  t.deepEqual(readMidi('launchkey:pads+active'), {
    device: 'launchkey',
    only: ['keys', 'pads', 'buttons'],
  })
})

test('the computer keys start in the app the controller plays', async (t) => {
  const front = async (more: Partial<JamRequest>, active: string[]) => {
    const tmux = fakeTmux()
    const { deps } = fakeDeps({
      installed: ALL,
      midi: ALL,
      parts: ALL,
      active,
      tmux,
    })
    await startJam({ words: ['band'], passThrough: [], ...more }, deps)
    return tmux.calls.findLast(
      (call) => call[0] === 'select-pane' && call.length === 3
    )
  }

  t.deepEqual(await front({}, TURNS), ['select-pane', '-t', '%2'])
  t.deepEqual(await front({ midiKeys: 'bass' }, TURNS), [
    'select-pane',
    '-t',
    '%1',
  ])
  t.deepEqual(await front({}, []), ['select-pane', '-t', '%0'])
})

test('without tDrums, the pads play the drums of tBand', async (t) => {
  t.deepEqual(await turnValues(['live']), [
    'tband auto:pads+active',
    'tpiano auto:active',
    'tfx auto:knobs+faders',
  ])
})

test('tSampler takes turns too, over --sync, from the version that can', async (t) => {
  const { commands } = await printed(
    ['beats'],
    {},
    { parts: ALL, active: [...TURNS, 'tsampler'] }
  )
  t.deepEqual(commands, [
    'tdrums --sync --midi auto:pads+active',
    'tsampler --sync --midi auto:active',
    'tfx --sync --midi auto:knobs+faders',
  ])
})

const mixing = async (
  words: string[],
  more: Partial<JamRequest> = {},
  mixer = [...TURNS, 'tsampler']
) => {
  const { commands, midi } = await printed(words, more, { parts: ALL, mixer })
  return {
    midi,
    values: commands.map((line) => line.replaceAll(/ --sync| --midi/gv, '')),
  }
}

test('without tFx the knobs go with the keys, and each app has a fader', async (t) => {
  const { values, midi } = await mixing(['band', 'piano'], { fx: false })
  t.deepEqual(values, [
    'tdrums auto:pads+faders+active+active-knobs',
    'TSOUNDKIT_FADER=2 tbass auto:faders+active+active-knobs',
    'TSOUNDKIT_FADER=3 tsynth auto:faders+active+active-knobs',
    'TSOUNDKIT_FADER=4 tpiano auto:faders+active+active-knobs',
  ])
  t.deepEqual(midi, [
    '  MIDI: from every MIDI device, the keys, knobs and buttons go to tPiano first, and the device or track buttons switch between tPiano, tDrums, tBass and tSynth; the pads to tDrums; a fader each for how loud tDrums, tBass, tSynth and tPiano are, from the left. --midi-keys picks who is first, --midi-pads and --midi-knobs who gets those',
  ])
})

test('two of one app take turns and have a fader each, and either can be first', async (t) => {
  const { values, midi } = await mixing(['piano', 'piano'], { fx: false })
  t.deepEqual(values, [
    'tpiano auto:pads+faders+active+active-knobs',
    'TSOUNDKIT_COPY=2 TSOUNDKIT_FADER=2 tpiano auto:faders+active+active-knobs',
  ])
  t.regex(midi[0]!, /switch between tPiano and tPiano 2/v)
  const second = await mixing(['piano', 'piano'], { midiKeys: 'piano-2' })
  t.is(
    second.values[1],
    'TSOUNDKIT_COPY=2 TSOUNDKIT_ACTIVE=tpiano-2 TSOUNDKIT_FADER=2 tpiano auto:pads+faders+active'
  )
  const first = await mixing(['piano', 'piano'], { midiKeys: 'piano' })
  t.notRegex(first.values.join(' '), /ACTIVE/v)
})

test('tFx keeps the knobs, and the faders are still a mixer', async (t) => {
  const { values } = await mixing(['band'])
  t.deepEqual(values, [
    'tdrums auto:pads+faders+active',
    'TSOUNDKIT_FADER=2 tbass auto:faders+active',
    'TSOUNDKIT_FADER=3 tsynth auto:faders+active',
    'tfx auto:knobs+faders',
  ])
})

test('an app picked for the knobs has them and the faders for good', async (t) => {
  const { values } = await mixing(['band'], { fx: false, midiKnobs: 'bass' })
  t.deepEqual(values, [
    'tdrums auto:pads+active',
    'tbass auto:knobs+faders+active',
    'tsynth auto:active',
  ])
})

test('an older app has no fader and leaves the knobs alone', async (t) => {
  const { commands } = await printed(
    ['band'],
    { fx: false },
    { parts: ALL, active: ['tdrums'], mixer: ['tbass', 'tsynth'] }
  )
  t.deepEqual(
    commands.map((line) => line.replaceAll(/ --sync| --midi/gv, '')),
    [
      'tdrums auto:pads+active',
      'tbass auto:faders+active+active-knobs',
      'TSOUNDKIT_FADER=2 tsynth auto:faders+active+active-knobs',
    ]
  )
})

test('parts that leave the knobs and faders out are respected', async (t) => {
  const { values } = await mixing(['band'], {
    fx: false,
    midi: 'auto:pads+active',
  })
  t.deepEqual(values, [
    'tdrums auto:pads+active',
    'tbass auto:active',
    'tsynth auto:active',
  ])
  t.is(readMidiHelp('  --midi  auto:active+active-knobs'), 'mixer')
})

test('every app at once hears it all, though each would take turns', async (t) => {
  const active = ['tdrums', 'tbass']
  const everything = 'keys+pads+knobs+faders+buttons'
  for (const value of ['auto', 'auto:all']) {
    // eslint-disable-next-line no-await-in-loop
    const { commands } = await printed(
      ['rhythm'],
      { passThrough: ['--midi', value] },
      { active, parts: ['tfx'] }
    )
    t.deepEqual(commands.slice(0, 2), [
      `tdrums --sync --midi auto:${everything}`,
      `tbass --sync --midi auto:${everything}`,
    ])
  }

  t.deepEqual(readMidi('launchkey:all'), { device: 'launchkey' })
})
