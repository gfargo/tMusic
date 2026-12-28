import test from 'ava'
import { splitAtDashes, takeMidi, takeTempo } from '../args.js'

test('the words after -- are for the apps', (t) => {
  t.deepEqual(splitAtDashes(['band', '--no-fx', '--', '--tempo', '110']), {
    own: ['band', '--no-fx'],
    passThrough: ['--tempo', '110'],
  })
  t.deepEqual(splitAtDashes(['band']), { own: ['band'], passThrough: [] })
  t.deepEqual(splitAtDashes(['band', '--']), { own: ['band'], passThrough: [] })
})

test('the tempo comes out of the flags, however it is typed', (t) => {
  for (const flags of [
    ['--tempo', '110', '--output', 'sox'],
    ['--tempo=110', '--output', 'sox'],
    ['-t', '110', '--output', 'sox'],
    ['-t110', '--output', 'sox'],
    ['--output', 'sox', '--tempo', '110'],
  ]) {
    t.deepEqual(takeTempo(flags), { tempo: '110', rest: ['--output', 'sox'] })
  }
})

test('the last tempo typed wins, and a tempo with no value stays put', (t) => {
  t.is(takeTempo(['-t', '90', '--tempo', '120']).tempo, '120')
  t.deepEqual(takeTempo(['--tempo']), { tempo: undefined, rest: ['--tempo'] })
  t.deepEqual(takeTempo(['--sound', 'organ']), {
    tempo: undefined,
    rest: ['--sound', 'organ'],
  })
})

test('--midi comes out of the flags, however it is typed', (t) => {
  for (const flags of [
    ['--midi', 'off', '--output', 'sox'],
    ['--midi=off', '--output', 'sox'],
    ['--output', 'sox', '--midi', 'auto', '--midi', 'off'],
  ]) {
    t.deepEqual(takeMidi(flags), { midi: 'off', rest: ['--output', 'sox'] })
  }

  t.deepEqual(takeMidi(['--output', 'sox']), {
    midi: undefined,
    rest: ['--output', 'sox'],
  })
  // No value: empty, which is refused, rather than eating the next flag.
  t.deepEqual(takeMidi(['--midi', '--mute']), { midi: '', rest: ['--mute'] })
  t.deepEqual(takeMidi(['--midi']), { midi: '', rest: [] })
})
