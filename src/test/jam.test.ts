import fs from 'node:fs'
import test from 'ava'
import {
  againJam,
  listText,
  startJam,
  stopJam,
  type JamRequest,
} from '../jam.js'
import { readLastJam, writeLastJam } from '../last.js'
import { fakeDeps, fakeTmux } from './fakes.js'

const ask = (words: string[], more: Partial<JamRequest> = {}): JamRequest => ({
  words,
  passThrough: [],
  ...more,
})

const commandOf = (call: string[]) => call.slice(call.indexOf('sh'))

test('a jam in a new tmux session, attached here', async (t) => {
  const { deps, out, tmux } = fakeDeps({ installed: ['tdrums'] })
  t.is(
    await startJam(ask(['band'], { passThrough: ['--tempo', '110'] }), deps),
    0
  )
  const made = tmux.calls.find((call) => call[0] === 'new-session')!
  t.deepEqual(made.slice(0, 13), [
    'new-session',
    '-d',
    '-P',
    '-F',
    '#{session_name} #{window_id} #{pane_id}',
    '-s',
    'tmusic',
    '-n',
    'tmusic',
    '-x',
    '200',
    '-y',
    '50',
  ])
  // The first pane is the leader, by its full path, with the tempo.
  t.true(
    commandOf(made)[2]!.startsWith('/usr/local/bin/tdrums --sync --tempo 110\n')
  )
  const splits = tmux.calls.filter((call) => call[0] === 'split-window')
  t.is(splits.length, 3)
  t.true(
    commandOf(splits[0]!)[2]!.includes('npx -y @gfargo/tbass@latest --sync\n')
  )
  t.false(commandOf(splits[0]!)[2]!.includes('--tempo'))
  const layout = tmux.calls.findLast((call) => call[0] === 'select-layout')!
  t.regex(
    layout[3]!,
    /^[\da-f]{4},200x50,0,0\{143x50,0,0\[.*\],56x50,144,0,3\}$/v
  )
  t.deepEqual(tmux.attached, [['attach-session', '-t', '=tmusic']])
  const text = out.join('\n')
  t.true(
    text.includes(
      'tDrums  installed (/usr/local/bin/tdrums), leads the beat at 110 BPM'
    )
  )
  t.true(
    text.includes(
      'tBass   not installed, runs with npx -y @gfargo/tbass@latest'
    )
  )
  t.true(
    text.includes(
      'Started the tmux session tmusic: tFx on the right, the others in 2 rows (2 + 1).'
    )
  )
  t.true(text.includes('tmux kill-session -t tmusic'))
  const kept = readLastJam(deps.lastFile)
  t.true(kept.ok)
  if (!kept.ok) {
    return
  }

  t.deepEqual(kept.jam.apps, ['drums', 'bass', 'synth'])
  t.is(kept.jam.tempo, '110')
  t.deepEqual(kept.jam.passThrough, [])
  t.deepEqual(kept.jam.running, {
    session: 'tmusic',
    windowId: '@1',
    made: 'session',
  })
})

test('inside tmux, a new window in the session it runs in', async (t) => {
  const { deps, out, tmux } = fakeDeps({
    inside: true,
    tmux: fakeTmux({
      currentSize: { columns: 180, rows: 45 },
      windowSize: { columns: 180, rows: 45 },
    }),
  })
  t.is(await startJam(ask(['keys']), deps), 0)
  t.truthy(tmux.calls.find((call) => call[0] === 'new-window'))
  t.falsy(tmux.calls.find((call) => call[0] === 'new-session'))
  t.false(tmux.calls.some((call) => call[0] === 'has-session'))
  t.deepEqual(tmux.attached, [])
  t.true(out.join('\n').includes('Opened a window in the tmux session work'))
})

test('a window too small is said before anything starts', async (t) => {
  const { deps, errors, tmux } = fakeDeps({
    terminalSize: { columns: 80, rows: 25 },
  })
  t.is(await startJam(ask(['band']), deps), 1)
  t.false(tmux.calls.some((call) => call[0] === 'new-session'))
  t.regex(
    errors.join('\n'),
    /needs a window of at least \d+×\d.*this one is 80×24\. Try fewer apps, or --no-fx/v
  )
  t.false(fs.existsSync(deps.lastFile))
})

test('a window tmux makes smaller than asked closes again', async (t) => {
  const { deps, errors, tmux } = fakeDeps({
    tmux: fakeTmux({ windowSize: { columns: 90, rows: 30 } }),
  })
  t.is(await startJam(ask(['band']), deps), 1)
  t.truthy(tmux.calls.find((call) => call[0] === 'kill-session'))
  t.regex(errors.join('\n'), /this one is 90×30/v)
})

test('a jam already running is not started twice', async (t) => {
  const { deps, errors, tmux } = fakeDeps({
    tmux: fakeTmux({ sessions: ['tmusic'] }),
  })
  t.is(await startJam(ask(['band']), deps), 1)
  t.false(tmux.calls.some((call) => call[0] === 'new-session'))
  t.true(
    errors
      .join('\n')
      .includes('tmux attach -t tmusic shows it, and tmusic stop ends it')
  )
})

test('without tmux, the commands to run are printed, and it still works', async (t) => {
  const { deps, out, errors } = fakeDeps({
    tmux: fakeTmux({ installed: false }),
  })
  t.is(
    await startJam(ask(['beats'], { passThrough: ['--output', 'sox'] }), deps),
    0
  )
  t.deepEqual(errors, [])
  const text = out.join('\n')
  t.true(
    text.includes(
      "tmux isn't installed, so here are the commands to run, one per terminal:"
    )
  )
  t.true(text.includes('  1. npx -y @gfargo/tdrums@latest --sync --output sox'))
  t.true(text.includes('  2. npx -y @gfargo/tsampler@latest --output sox'))
  t.true(text.includes('  3. npx -y @gfargo/tfx@latest --sync --output sox'))
  t.true(readLastJam(deps.lastFile).ok)
})

test('--no-tmux prints the commands even with tmux there', async (t) => {
  const { deps, out, tmux } = fakeDeps({
    environment: { TERM_PROGRAM: 'iTerm.app' },
    installed: ['osascript'],
  })
  t.is(await startJam(ask(['rhythm'], { tmux: false }), deps), 0)
  t.false(tmux.calls.some((call) => call[0] === 'new-session'))
  const text = out.join('\n')
  t.true(text.includes('Run these, one per terminal:'))
  t.true(
    text.includes(
      'iTerm2 can open them for you, each in a tab of its own: tmusic drums bass --open'
    )
  )
})

test('--open opens a tab for each app, the leader first', async (t) => {
  const { deps, out, ran } = fakeDeps({
    environment: { TERM_PROGRAM: 'WezTerm' },
    installed: ['wezterm'],
  })
  t.is(await startJam(ask(['rhythm'], { open: true }), deps), 0)
  t.is(ran.length, 3)
  t.true(ran.every((argv) => argv[0] === 'wezterm'))
  t.true(ran[0]!.at(-1)!.startsWith('npx -y @gfargo/tdrums@latest --sync\n'))
  t.true(out.at(-1)!.includes('Opened 3 tabs in WezTerm, tDrums first.'))
})

test('--open in a terminal that cannot says so, and prints the commands', async (t) => {
  const { deps, out, errors, ran } = fakeDeps()
  t.is(await startJam(ask(['rhythm'], { open: true }), deps), 1)
  t.deepEqual(ran, [])
  t.true(out.join('\n').includes('  1. npx -y @gfargo/tdrums@latest --sync'))
  t.true(errors.join('\n').includes("This terminal can't open tabs"))
})

test('a tempo out of range, or an unknown app, is a usage error', async (t) => {
  t.is(await startJam(ask(['band'], { tempo: '500' }), fakeDeps().deps), 2)
  t.is(
    await startJam(
      ask(['band'], { passThrough: ['-t', 'fast'] }),
      fakeDeps().deps
    ),
    2
  )
  const { deps, errors } = fakeDeps()
  t.is(await startJam(ask(['bnad']), deps), 2)
  t.true(errors[0]!.includes('Did you mean band?'))
})

test('--dry-run says where each app would go and starts nothing', async (t) => {
  const { deps, out, tmux } = fakeDeps()
  t.is(await startJam(ask(['rhythm'], { dryRun: true }), deps), 0)
  t.false(tmux.calls.some((call) => call[0] === 'new-session'))
  t.true(
    out
      .join('\n')
      .includes(
        'Would open the tmux session tmusic (200×50): tFx on the right, the others side by side.'
      )
  )
  t.false(fs.existsSync(deps.lastFile))
})

test('again starts the last jam with its layout and flags', async (t) => {
  const first = fakeDeps()
  await startJam(
    ask(['drums', 'synth'], {
      fx: false,
      fxAt: 'top',
      passThrough: ['--tempo', '96', '--output', 'sox'],
    }),
    first.deps
  )
  const { deps, out, tmux } = fakeDeps({ lastFile: first.deps.lastFile })
  t.is(await againJam(ask([]), deps), 0)
  t.is(
    out[0],
    'Again: tmusic drums synth --no-fx --fx-at top --tempo 96 -- --output sox'
  )
  const made = tmux.calls.find((call) => call[0] === 'new-session')!
  t.true(
    made
      .at(-1)!
      .includes('npx -y @gfargo/tdrums@latest --sync --output sox --tempo 96')
  )
  t.is(tmux.calls.filter((call) => call[0] === 'split-window').length, 1)
})

test('again takes a flag typed now over the one kept', async (t) => {
  const first = fakeDeps()
  await startJam(ask(['rhythm']), first.deps)
  const { deps, out } = fakeDeps({ lastFile: first.deps.lastFile })
  t.is(await againJam(ask([], { tmux: false, tempo: '120' }), deps), 0)
  t.is(out[0], 'Again: tmusic drums bass --tempo 120 --no-tmux')
  t.true(
    out
      .join('\n')
      .includes('1. npx -y @gfargo/tdrums@latest --sync --tempo 120')
  )
})

test('again after a jam with tBand starts tBand, not the band preset', async (t) => {
  for (const [words, line] of [
    [['live'], 'tband piano'],
    [['tband'], 'tband'],
  ] as const) {
    const first = fakeDeps({
      environment: { TERM_PROGRAM: 'WezTerm' },
      installed: ['wezterm'],
    })
    // eslint-disable-next-line no-await-in-loop
    await startJam(
      ask([...words], { tmux: false, midiKeys: 'band' }),
      first.deps
    )
    t.true(
      first.out.join('\n').includes(`: tmusic ${line} --midi-keys band --open`)
    )
    const kept = readLastJam(first.deps.lastFile)
    t.true(kept.ok && kept.jam.apps[0] === 'band')

    const { deps, out } = fakeDeps({ lastFile: first.deps.lastFile })
    // eslint-disable-next-line no-await-in-loop
    t.is(await againJam(ask([]), deps), 0)
    t.is(out[0], `Again: tmusic ${line} --midi-keys band --no-tmux`)
    const again = readLastJam(deps.lastFile)
    t.deepEqual(again.ok && again.jam.apps, kept.ok && kept.jam.apps)
  }
})

test('again with no last jam, or with app names', async (t) => {
  const { deps, errors } = fakeDeps()
  t.is(await againJam(ask([]), deps), 1)
  t.true(errors[0]!.startsWith('There is no last jam yet.'))
  t.is(await againJam(ask(['band']), deps), 2)
})

test('stop ends the session the jam made, and only once', (t) => {
  const tmux = fakeTmux({ sessions: ['tmusic'] })
  const { deps, out } = fakeDeps({ tmux })
  writeLastJam(deps.lastFile, {
    version: 1,
    apps: ['drums'],
    fx: true,
    fxAt: 'auto',
    passThrough: [],
    tmux: true,
    open: false,
    running: { session: 'tmusic', windowId: '@1', made: 'session' },
    startedAt: '2026-12-20T12:00:00.000Z',
  })
  t.is(stopJam(deps), 0)
  t.is(out.at(-1), 'Stopped the jam: ended the tmux session tmusic.')
  const kept = readLastJam(deps.lastFile)
  t.true(kept.ok && kept.jam.running === undefined)
  t.is(stopJam(deps), 0)
  t.is(out.at(-1), 'No jam is running in tmux.')
})

test('stop closes the window a jam opened inside tmux', (t) => {
  const { deps, out, tmux } = fakeDeps()
  writeLastJam(deps.lastFile, {
    version: 1,
    apps: ['drums'],
    fx: true,
    fxAt: 'auto',
    passThrough: [],
    tmux: true,
    open: false,
    running: { session: 'work', windowId: '@7', made: 'window' },
    startedAt: '2026-12-20T12:00:00.000Z',
  })
  t.is(stopJam(deps), 0)
  t.deepEqual(tmux.calls.at(-1), ['kill-window', '-t', '@7'])
  t.is(
    out.at(-1),
    'Stopped the jam: closed its window in the tmux session work.'
  )
})

test('list shows the presets and the apps', (t) => {
  const text = listText()
  t.true(text.includes('  band    drums bass synth  A whole band'))
  t.true(
    text.includes(
      '  sampler  tSampler  50×16  Record and chop sounds into slices'
    )
  )
})
