import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { JamDeps } from '../jam.js'
import { Tmux, type RunResult, type TmuxRunner } from '../tmux.js'

/**
A tmux that keeps every command it's given and answers like a real one.
*/
export type FakeTmux = TmuxRunner & {
  readonly calls: string[][]
  attached: string[][]
}

export const fakeTmux = ({
  installed = true,
  sessions = [] as string[],
  windowSize = { columns: 200, rows: 50 },
  currentSize = { columns: 200, rows: 50 },
  status = 'on',
} = {}): FakeTmux => {
  const calls: string[][] = []
  const panes: string[] = []
  const ok = (stdout = ''): RunResult => ({ status: 0, stdout, stderr: '' })
  const fake: FakeTmux = {
    calls,
    attached: [],
    run(args) {
      calls.push([...args])
      const [command] = args
      if (!installed) {
        return { status: 127, stdout: '', stderr: 'spawn tmux ENOENT' }
      }

      switch (command) {
        case 'has-session': {
          const name = args[2]?.replace('=', '') ?? ''
          return sessions.includes(name)
            ? ok()
            : { status: 1, stdout: '', stderr: `can't find session: ${name}` }
        }

        case 'show-options': {
          return ok(`${status}\n`)
        }

        case 'display-message': {
          if (args.includes('#{window_name}')) {
            return ok('tmusic\n')
          }

          const size = args.includes('-t') ? windowSize : currentSize
          return ok(`${size.columns} ${size.rows}\n`)
        }

        case 'new-session':
        case 'new-window': {
          panes.push('%0')
          return ok(`${command === 'new-session' ? 'tmusic' : 'work'} @1 %0\n`)
        }

        case 'split-window': {
          const id = `%${panes.length}`
          panes.push(id)
          return ok(`${id}\n`)
        }

        case 'list-panes': {
          return ok(`${panes.join('\n')}\n`)
        }

        case 'kill-session': {
          const name = args[2]?.replace('=', '') ?? ''
          const at = sessions.indexOf(name)
          if (at === -1) {
            return { status: 1, stdout: '', stderr: 'no session' }
          }

          sessions.splice(at, 1)
          return ok()
        }

        case undefined:
        default: {
          return ok()
        }
      }
    },
    interactive(args) {
      fake.attached.push([...args])
      return 0
    },
  }
  return fake
}

export const temporaryFolder = (): string =>
  fs.mkdtempSync(path.join(os.tmpdir(), 'tmusic-test-'))

export type Captured = {
  readonly deps: JamDeps
  readonly out: string[]
  readonly errors: string[]
  readonly ran: string[][]
}

/**
Everything a jam needs, faked: nothing is installed unless `installed`
names it, no app takes `--midi` unless `midi` names its command (nor parts of a
controller unless `parts` does, nor turns at one unless `active` does), and the last jam lives in a folder of its own.
*/
export const fakeDeps = ({
  tmux = fakeTmux(),
  installed = [] as string[],
  inside = false,
  terminalSize = { columns: 200, rows: 51 },
  interactive = true,
  environment = {},
  lastFile = path.join(temporaryFolder(), 'last-jam.json'),
  runStatus = 0,
  midi = [] as string[],
  parts = [] as string[],
  active = [] as string[],
  mixer = [] as string[],
  windows = false,
} = {}): Captured & { tmux: FakeTmux } => {
  const out: string[] = []
  const errors: string[] = []
  const ran: string[][] = []
  const deps: JamDeps = {
    out(text) {
      out.push(text)
    },
    error(text) {
      errors.push(text)
    },
    which: (bin) =>
      installed.includes(bin) ? `/usr/local/bin/${bin}` : undefined,
    tmux: new Tmux(tmux),
    inside,
    ...(terminalSize !== undefined && { terminalSize }),
    interactive,
    lastFile,
    syncAddress: '/tmp/tsoundkit-sync-501.sock',
    async askMidi(argv) {
      const named = (bin: string): boolean =>
        argv.at(-1)!.replace('@latest', '').endsWith(`/${bin}`)
      if (mixer.some((bin) => named(bin))) {
        return 'mixer'
      }

      if (active.some((bin) => named(bin))) {
        return 'active'
      }

      return parts.some((bin) => named(bin))
        ? 'parts'
        : midi.some((bin) => named(bin))
          ? 'devices'
          : 'none'
    },
    platform: windows ? 'win32' : 'darwin',
    prepareSync: async () => 'free',
    runCommand(argv) {
      ran.push([...argv])
      return runStatus
    },
    environment,
    now: () => new Date('2026-12-20T12:00:00Z'),
  }
  return { deps, out, errors, ran, tmux }
}
