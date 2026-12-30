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
  t.deepEqual(read.notes, ['drums is in the jam once already'])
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
