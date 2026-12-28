import fs from 'node:fs'
import path from 'node:path'
import test from 'ava'
import { againJam, startJam, type JamRequest } from '../jam.js'
import { readLastJam } from '../last.js'
import { askMidi, helpHasMidi } from '../midi.js'
import { fakeDeps, fakeTmux, temporaryFolder } from './fakes.js'

const ALL = ['tdrums', 'tpiano', 'tbass', 'tband', 'tsampler', 'tsynth', 'tfx']

/**
Start a jam without tmux, with every app installed, and read back the
commands it prints and what it says of MIDI.
*/
const printed = async (
  words: string[],
  more: Partial<JamRequest> = {},
  midi: string[] = ALL
) => {
  const fake = fakeDeps({ installed: ALL, midi })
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
    midi: lines.filter((line) => /midi/iv.test(line) && !/^ {2}\d/v.test(line)),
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
  const { commands, midi } = await printed(['band'], {}, ['tbass', 'tfx'])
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
      []
    )
    t.is(code, 0)
    t.deepEqual(commands, ['tdrums --sync', 'tbass --sync', 'tfx --sync'])
    t.deepEqual(midi, [
      '  MIDI: no app here is known to take --midi, so none is given it',
    ])
  }
})

test('an app picked for the keys that has no --midi is not replaced', async (t) => {
  const { commands, midi } = await printed(['rhythm'], { midiKeys: 'bass' }, [
    'tdrums',
  ])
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
      askMidi: async ([bin]) => (bin?.endsWith('/tbass') ? undefined : true),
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
  t.true(helpHasMidi('  Options\n    --sync   In time\n    --midi   Keyboards'))
  t.true(helpHasMidi('--midi <device>'))
  t.false(helpHasMidi('    --midi-file   Save here'))
  t.false(helpHasMidi('    --export      Save as MIDI, like --midi elsewhere'))

  const folder = temporaryFolder()
  const app = (name: string, script: string): string => {
    const file = path.join(folder, name)
    fs.writeFileSync(file, `#!/bin/sh\n${script}\n`, { mode: 0o755 })
    return file
  }

  const newer = app('newer', '[ "$1" = --help ] && echo "  --midi  Devices"')
  t.true(await askMidi([newer], 'installed'))
  t.false(await askMidi([app('older', 'echo "  --sync"')], 'installed'))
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
