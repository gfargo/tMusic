import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import test from 'ava'
import { appNamed } from '../apps.js'
import { whichOnPath } from '../commands.js'
import { startJam, stopJam } from '../jam.js'
import { planLayout } from '../layout.js'
import { readLastJam } from '../last.js'
import { systemTmux, Tmux } from '../tmux.js'
import { fakeDeps, temporaryFolder } from './fakes.js'

// These run the real tmux, on a server of their own (tmux -L), with
// `sleep` standing in for the apps. Each test kills only its own server.
const tmuxPath = whichOnPath()('tmux')
const real = tmuxPath === undefined ? test.skip : test.serial

const server = (name: string) => {
  const socket = `tmusic-test-${process.pid}-${name}`
  const runner = systemTmux({ socket })
  return {
    runner,
    tmux: new Tmux(runner),
    // End this server alone, and take away the socket file it leaves.
    close() {
      runner.run(['kill-server'])
      fs.rmSync(
        path.join(
          process.env['TMUX_TMPDIR'] ?? '/tmp',
          `tmux-${os.userInfo().uid}`,
          socket
        ),
        { force: true }
      )
    },
  }
}

const panesOf = (run: ReturnType<typeof systemTmux>['run'], target: string) =>
  run([
    'list-panes',
    '-t',
    target,
    '-F',
    '#{pane_title} #{pane_width} #{pane_height} #{pane_left} #{pane_top} #{pane_current_command}',
  ])
    .stdout.trim()
    .split('\n')
    .map((line) => {
      const [title, width, height, x, y, command] = line.split(' ', 6)
      return {
        title: title!,
        width: Number(width),
        height: Number(height),
        x: Number(x),
        y: Number(y),
        command: command!,
      }
    })

const waitFor = async (check: () => boolean, seconds = 15) => {
  for (let tries = 0; tries < seconds * 10 && !check(); tries++) {
    // eslint-disable-next-line no-await-in-loop
    await new Promise((resolve) => {
      setTimeout(resolve, 100)
    })
  }

  return check()
}

real(
  'tmux lays the panes out as planned, each at its minimum or more',
  async (t) => {
    const { runner, tmux, close } = server('layout')
    try {
      const apps = ['drums', 'bass', 'synth'].map((name) => appNamed(name))
      const fx = appNamed('fx')
      const started = tmux.start(
        [...apps, fx].map((app) => ({
          title: app.title,
          command: ['sleep', '30'],
        })),
        {
          inside: false,
          size: { columns: 200, rows: 50 },
          layoutFor(size) {
            const plan = planLayout(size, apps, fx, 'top')
            return plan.ok ? plan.layout : undefined
          },
        }
      )
      t.false('tooSmall' in started)
      if ('tooSmall' in started) {
        return
      }

      t.is(started.session, 'tmusic')
      t.true(tmux.hasSession('tmusic'))
      t.is(
        runner.run(['show-options', '-sv', 'focus-events']).stdout.trim(),
        'on'
      )
      const panes = panesOf(runner.run, started.windowId)
      t.deepEqual(
        panes.map((pane) => pane.title),
        ['tFx', 'tDrums', 'tBass', 'tSynth']
      )
      // TFx is a strip along the top, as short as it can draw in.
      t.like(panes[0], { width: 200, height: 18, x: 0, y: 0 })
      for (const pane of panes) {
        const app = [...apps, fx].find((each) => each.title === pane.title)!
        t.true(
          pane.width >= app.minColumns,
          `${pane.title} width ${pane.width}`
        )
        t.true(
          pane.height >= app.minRows,
          `${pane.title} height ${pane.height}`
        )
      }

      // Until a pane has started its command, tmux gives its own name for it.
      t.true(
        await waitFor(() =>
          panesOf(runner.run, started.windowId).every(
            (pane) => pane.command === 'sleep'
          )
        )
      )

      t.true(tmux.stop(started))
      t.false(tmux.hasSession('tmusic'))
    } finally {
      close()
    }
  }
)

const lines = (file: string): string[] =>
  fs.existsSync(file)
    ? fs.readFileSync(file, 'utf8').trim().split('\n').toSorted()
    : []

real(
  'a whole jam starts in tmux, in time, and tmusic stop ends it',
  async (t) => {
    const { runner, tmux, close } = server('jam')
    // Fake apps: each writes down how it was started, then waits, as an app
    // would.
    const bin = temporaryFolder()
    const log = path.join(bin, 'started.log')
    for (const name of ['tdrums', 'tbass', 'tsynth', 'tfx']) {
      fs.writeFileSync(
        path.join(bin, name),
        `#!/bin/sh\necho "${name} $*" >> '${log}'\nexec sleep 30\n`,
        { mode: 0o755 }
      )
    }

    const syncAddress = path.join(temporaryFolder(), 'sync.sock')
    const { deps, out } = fakeDeps({ interactive: false })
    const jamDeps = {
      ...deps,
      tmux,
      which: whichOnPath({ PATH: bin }),
      syncAddress,
    }
    const beat = net.createServer()
    try {
      t.is(
        await startJam(
          {
            words: ['band'],
            fxAt: 'side',
            passThrough: ['--tempo', '100', '--output', 'none'],
          },
          jamDeps
        ),
        0
      )
      t.true(out.join('\n').includes('see it with tmux attach -t tmusic'))
      t.deepEqual(
        panesOf(runner.run, 'tmusic').map((pane) => pane.title),
        ['tDrums', 'tBass', 'tSynth', 'tFx']
      )

      // The leader starts at once, with the tempo; the others wait for its beat.
      t.true(await waitFor(() => lines(log).length > 0))
      t.deepEqual(lines(log), ['tdrums --sync --output none --tempo 100'])
      t.true(
        await waitFor(() =>
          runner
            .run(['capture-pane', '-p', '-t', 'tmusic:0.1'])
            .stdout.includes('Waiting for tDrums to start the beat...')
        )
      )

      // Once the leader's socket is there, the others start, without the tempo.
      await new Promise<void>((resolve) => {
        beat.listen(syncAddress, resolve)
      })
      t.true(await waitFor(() => lines(log).length === 4))
      t.deepEqual(lines(log), [
        'tbass --sync --output none',
        'tdrums --sync --output none --tempo 100',
        'tfx --sync --output none',
        'tsynth --sync --output none',
      ])

      const kept = readLastJam(deps.lastFile)
      t.true(kept.ok && kept.jam.running?.session === 'tmusic')
      t.is(stopJam(jamDeps), 0)
      t.false(tmux.hasSession('tmusic'))
    } finally {
      beat.close()
      close()
    }
  }
)
