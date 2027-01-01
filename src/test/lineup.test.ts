import test from 'ava'
import { APPS, findApp } from '../apps.js'
import {
  PRESETS,
  jamApps,
  leaderOf,
  readLineup,
  suggestion,
} from '../lineup.js'

const names = (words: string[], options?: { fx?: boolean }) => {
  const read = readLineup(words, options)
  if (!read.ok) {
    throw new Error(read.problem)
  }

  return jamApps(read.lineup).map((app) => app.name)
}

test('apps are named short, by command, by title or by package', (t) => {
  const words = ['drums', 'tdrums', 'tDrums', 'TDRUMS', '@gfargo/tdrums']
  t.deepEqual(
    words.map((word) => findApp(word)?.name),
    words.map(() => 'drums')
  )
  t.is(findApp('drum'), undefined)
})

test('every app maps to its own package and command', (t) => {
  t.deepEqual(
    APPS.map((app) => `${app.name} ${app.bin} ${app.packageName}`),
    [
      'drums tdrums @gfargo/tdrums',
      'piano tpiano @gfargo/tpiano',
      'bass tbass @gfargo/tbass',
      'band tband @gfargo/tband',
      'sampler tsampler @gfargo/tsampler',
      'synth tsynth @gfargo/tsynth',
      'guide tguide @gfargo/tguide',
      'fx tfx @gfargo/tfx',
    ]
  )
})

test('the presets', (t) => {
  t.deepEqual(names(['band']), ['drums', 'bass', 'synth', 'fx'])
  t.deepEqual(names(['keys']), ['piano', 'synth', 'fx'])
  t.deepEqual(names(['beats']), ['drums', 'sampler', 'fx'])
  t.deepEqual(names(['rhythm']), ['drums', 'bass', 'fx'])
  t.deepEqual(names(['live']), ['band', 'piano', 'fx'])
  for (const preset of PRESETS) {
    t.true(
      preset.apps.every((name) => findApp(name) !== undefined),
      preset.name
    )
  }
})

test('tFx joins unless --no-fx, and naming it adds it anyway', (t) => {
  t.deepEqual(names(['drums', 'bass']), ['drums', 'bass', 'fx'])
  t.deepEqual(names(['drums', 'bass'], { fx: false }), ['drums', 'bass'])
  t.deepEqual(names(['fx', 'drums'], { fx: false }), ['drums', 'fx'])
  t.deepEqual(names(['tfx', 'drums']), ['drums', 'fx'])
})

test('presets and apps mix, in order, and an app plays once', (t) => {
  const read = readLineup(['beats', 'bass', 'tdrums'])
  t.true(read.ok)
  if (!read.ok) {
    return
  }

  t.deepEqual(
    jamApps(read.lineup).map((app) => app.name),
    ['drums', 'sampler', 'bass', 'fx']
  )
  t.deepEqual(read.notes, [
    'drums is in the jam once already; type drums twice for two',
  ])
})

test('an app typed twice plays twice, but for tFx and tGuide', (t) => {
  const played = (words: string[]) => {
    const read = readLineup(words)
    return read.ok ? jamApps(read.lineup).map((app) => app.name) : read.problem
  }

  t.deepEqual(played(['drums', 'piano', 'tPiano', 'piano']), [
    'drums',
    'piano',
    'piano-2',
    'piano-3',
    'fx',
  ])
  // As the last jam is kept, and as anyone may type it.
  t.deepEqual(played(['piano', 'piano-2']), ['piano', 'piano-2', 'fx'])
  t.deepEqual(played(['piano-2']), ['piano', 'fx'])
  t.deepEqual(played(['tband', 'tband']), ['band', 'band-2', 'fx'])
  t.deepEqual(played(['piano', 'guide', 'guide', 'fx', 'fx']), [
    'piano',
    'guide',
    'fx',
  ])
  t.is(
    played(Array.from({ length: 10 }, () => 'bass')) as string,
    'A jam has room for 9 of tBass at most.'
  )
  const second = findApp('tpiano-2')!
  t.is(second, findApp('piano-2')!)
  t.is(second.title, 'tPiano 2')
  t.is(second.bin, 'tpiano')
  t.is(findApp('fx-2'), undefined)
  t.is(findApp('piano-1'), findApp('piano'))
})

test('a name that is neither app nor preset says what was meant', (t) => {
  t.deepEqual(readLineup(['band', 'drumz']), {
    ok: false,
    problem:
      "There's no app or preset called drumz. Did you mean drums? Run tmusic list to see them.",
  })
  t.is(suggestion('tbas'), 'tbass')
  t.is(suggestion('kazoo'), undefined)
})

test('tFx on its own is not a jam', (t) => {
  const read = readLineup(['fx'])
  t.false(read.ok)
  t.false(readLineup([]).ok)
})

test('the first app that keeps time leads', (t) => {
  const leader = (words: string[]) => {
    const read = readLineup(words)
    return read.ok ? leaderOf(read.lineup)?.name : 'error'
  }

  t.is(leader(['band']), 'drums')
  t.is(leader(['keys']), 'piano')
  t.is(leader(['sampler', 'bass']), 'bass')
  t.is(leader(['sampler']), undefined)
})
