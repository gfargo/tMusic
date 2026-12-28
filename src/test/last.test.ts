import fs from 'node:fs'
import path from 'node:path'
import test from 'ava'
import {
  jamWords,
  lastJamPath,
  parseLastJam,
  readLastJam,
  withFlags,
  writeLastJam,
  type LastJam,
} from '../last.js'
import { temporaryFolder } from './fakes.js'

const jam: LastJam = {
  version: 1,
  apps: ['drums', 'bass', 'synth'],
  fx: true,
  fxAt: 'auto',
  tempo: '110',
  passThrough: ['--output', 'sox'],
  tmux: true,
  open: false,
  running: { session: 'tmusic', windowId: '@1', made: 'session' },
  startedAt: '2026-12-20T12:00:00.000Z',
}

test('the last jam lives in the shared config folder', (t) => {
  t.is(
    lastJamPath({ TSOUNDKIT_CONFIG_DIR: '/data/config' }),
    path.join('/data/config', 'tmusic', 'last-jam.json')
  )
})

test('a jam written is read back the same', (t) => {
  const file = path.join(temporaryFolder(), 'deeper', 'last-jam.json')
  writeLastJam(file, jam)
  t.deepEqual(readLastJam(file), { ok: true, jam })
  t.deepEqual(fs.readdirSync(path.dirname(file)), ['last-jam.json'])
})

test('no file, or one that is not a jam', (t) => {
  const folder = temporaryFolder()
  t.deepEqual(readLastJam(path.join(folder, 'none.json')), {
    ok: false,
    problem: 'none',
  })
  const broken = path.join(folder, 'broken.json')
  fs.writeFileSync(broken, '{"version": 1, "apps": [')
  t.deepEqual(readLastJam(broken), { ok: false, problem: 'broken' })
  t.is(parseLastJam({ ...jam, apps: ['kazoo'] }), undefined)
  t.is(parseLastJam({ ...jam, apps: [] }), undefined)
  t.is(parseLastJam({ ...jam, fxAt: 'left' }), undefined)
  t.is(parseLastJam({ ...jam, midi: 1 }), undefined)
  t.is(parseLastJam({ ...jam, midiPads: 1 }), undefined)
  t.is(parseLastJam({ ...jam, version: 2 }), undefined)
  t.is(parseLastJam({ ...jam, running: { session: 'tmusic' } }), undefined)
  t.deepEqual(parseLastJam(jam), jam)
})

test('the words that start a jam again', (t) => {
  t.deepEqual(jamWords(jam), [
    'drums',
    'bass',
    'synth',
    '--tempo',
    '110',
    '--',
    '--output',
    'sox',
  ])
  t.deepEqual(
    jamWords({ ...jam, fx: false, fxAt: 'top', tmux: false, passThrough: [] }),
    [
      'drums',
      'bass',
      'synth',
      '--no-fx',
      '--fx-at',
      'top',
      '--tempo',
      '110',
      '--no-tmux',
    ]
  )
  t.deepEqual(
    jamWords({ ...jam, midi: 'launchkey', midiKeys: 'bass' }).slice(5, 10),
    ['--midi', 'launchkey', '--midi-keys', 'bass', '--']
  )
  t.deepEqual(withFlags(jamWords(jam), ['--open']).slice(3, 6), [
    '--tempo',
    '110',
    '--open',
  ])
})
