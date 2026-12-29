import fs from 'node:fs'
import path from 'node:path'
import test from 'ava'
import {
  appCommands,
  paneScript,
  shellLine,
  shellQuote,
  whichOnPath,
} from '../commands.js'
import { readLineup, type Lineup } from '../lineup.js'
import { temporaryFolder } from './fakes.js'

const lineup = (...words: string[]): Lineup => {
  const read = readLineup(words)
  if (!read.ok) {
    throw new Error(read.problem)
  }

  return read.lineup
}

const nothing = () => undefined
const everything = (bin: string) => `/opt/bin/${bin}`

test('an app not installed runs the latest version with npx', (t) => {
  const commands = appCommands(lineup('band'), { which: nothing })
  t.deepEqual(
    commands.map((command) => shellLine(command.argv)),
    [
      'npx -y @gfargo/tdrums@latest --sync',
      'npx -y @gfargo/tbass@latest --sync',
      'npx -y @gfargo/tsynth@latest --sync',
      'npx -y @gfargo/tfx@latest --sync',
    ]
  )
  t.true(commands.every((command) => command.source === 'npx'))
  t.is(commands[0]!.path, undefined)
})

test('an installed app runs its own command, by full path in a pane', (t) => {
  const commands = appCommands(lineup('drums', 'bass'), {
    which: (bin) => (bin === 'tbass' ? '/opt/bin/tbass' : undefined),
  })
  t.deepEqual(commands[1]!.argv, ['tbass', '--sync'])
  t.deepEqual(commands[1]!.run, ['/opt/bin/tbass', '--sync'])
  t.is(commands[1]!.source, 'installed')
  t.is(commands[1]!.path, '/opt/bin/tbass')
  t.deepEqual(commands[0]!.run, [
    'npx',
    '-y',
    '@gfargo/tdrums@latest',
    '--sync',
  ])
})

test('tSampler gets --sync only to take turns', (t) => {
  const words = lineup('beats')
  const [, sampler] = appCommands(words, {
    which: everything,
    turns: words.apps,
  })
  t.deepEqual(sampler!.argv, ['tsampler', '--sync'])
  t.true(sampler!.follows)
})

test('without turns, tSampler gets no --sync and waits for no one', (t) => {
  const [drums, sampler, fx] = appCommands(lineup('beats'), {
    which: everything,
  })
  t.deepEqual(sampler!.argv, ['tsampler'])
  t.false(sampler!.follows)
  t.true(drums!.leads)
  t.true(fx!.follows)
  t.deepEqual(fx!.argv, ['tfx', '--sync'])
})

test('flags after -- go to every app, and the tempo to the leader', (t) => {
  const commands = appCommands(lineup('band'), {
    which: everything,
    passThrough: ['--output', 'sox'],
    tempo: '110',
  })
  t.deepEqual(
    commands.map((command) => shellLine(command.argv)),
    [
      'tdrums --sync --output sox --tempo 110',
      'tbass --sync --output sox',
      'tsynth --sync --output sox',
      'tfx --sync --output sox',
    ]
  )
  t.deepEqual(
    commands.map((command) => [command.leads, command.follows]),
    [
      [true, false],
      [false, true],
      [false, true],
      [false, true],
    ]
  )
})

test('words that need it are quoted for the shell', (t) => {
  t.is(shellQuote('tdrums'), 'tdrums')
  t.is(shellQuote('/opt/My Apps/tdrums'), "'/opt/My Apps/tdrums'")
  t.is(shellQuote("it's"), String.raw`'it'\''s'`)
  t.is(shellQuote(''), "''")
})

test('a follower waits for the leader, the leader goes straight away', (t) => {
  const [drums, bass] = appCommands(lineup('rhythm'), { which: everything })
  const options = {
    syncAddress: '/tmp/tsoundkit-sync-501.sock',
    leaderTitle: 'tDrums',
  }
  const leader = paneScript(drums!, options)
  const follower = paneScript(bass!, options)
  t.false(leader.includes('-S'))
  t.true(leader.startsWith('/opt/bin/tdrums --sync\n'))
  t.true(follower.includes("echo 'Waiting for tDrums to start the beat...'"))
  t.true(follower.includes('[ ! -S /tmp/tsoundkit-sync-501.sock ]'))
  t.true(follower.includes('\n/opt/bin/tbass --sync\n'))
  t.true(follower.includes('Press Enter to close this pane.'))
})

test('a pane script runs in sh', async (t) => {
  const { spawnSync } = await import('node:child_process')
  const [drums, bass] = appCommands(lineup('rhythm'), {
    which: () => '/bin/echo',
  })
  const folder = temporaryFolder()
  const socket = path.join(folder, 'missing.sock')
  // The leader runs and ends; a follower whose leader never comes waits,
  // so it is checked for syntax only.
  const ran = spawnSync(
    'sh',
    ['-c', paneScript(drums!, { syncAddress: socket })],
    {
      encoding: 'utf8',
    }
  )
  t.is(ran.status, 0)
  t.is(ran.stdout, '--sync\n')
  const checked = spawnSync('sh', [
    '-n',
    '-c',
    paneScript(bass!, { syncAddress: socket }),
  ])
  t.is(checked.status, 0)
})

test('an app that stops with an error keeps its pane open until Enter', async (t) => {
  const { spawnSync } = await import('node:child_process')
  const [drums] = appCommands(lineup('drums'), {
    which: () => '/usr/bin/false',
  })
  const ran = spawnSync('sh', ['-c', paneScript(drums!)], {
    encoding: 'utf8',
    input: '\n',
  })
  t.is(ran.status, 0)
  t.true(ran.stdout.includes('tDrums stopped (exit code 1).'))
})

test('which finds an executable on PATH', (t) => {
  const folder = temporaryFolder()
  const bin = path.join(folder, 'tdrums')
  fs.writeFileSync(bin, '#!/bin/sh\n', { mode: 0o755 })
  fs.writeFileSync(path.join(folder, 'tbass'), 'not runnable', { mode: 0o644 })
  const which = whichOnPath(
    { PATH: `/nowhere${path.delimiter}${folder}` },
    'linux'
  )
  t.is(which('tdrums'), bin)
  t.is(which('tbass'), undefined)
  t.is(which('tsynth'), undefined)
})
