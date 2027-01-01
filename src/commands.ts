import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { COPY_VARIABLE } from '@gfargo/tsoundkit/copies'
import { FADER, FIRST_APP } from '@gfargo/tsoundkit/jam'
import { KEY_VARIABLE } from '@gfargo/tsoundkit/scales'
import type { App } from './apps.js'
import { jamApps, leaderOf, type Lineup } from './lineup.js'

/**
Where a command is on PATH, or nothing. Tests pass their own.
*/
export type Which = (bin: string) => string | undefined

export const whichOnPath =
  (
    environment: NodeJS.ProcessEnv = process.env,
    platform: NodeJS.Platform = process.platform
  ): Which =>
  (bin) => {
    const folders = (environment['PATH'] ?? '')
      .split(path.delimiter)
      .filter((folder) => folder !== '')
    const endings =
      platform === 'win32'
        ? (environment['PATHEXT'] ?? '.EXE;.CMD;.BAT').split(';')
        : ['']
    for (const folder of folders) {
      for (const ending of endings) {
        const file = path.join(folder, bin + ending.toLowerCase())
        try {
          fs.accessSync(file, fs.constants.X_OK)
          if (fs.statSync(file).isFile()) {
            return file
          }
        } catch {}
      }
    }

    return undefined
  }

export type AppCommand = {
  readonly app: App
  /**
  The command and its flags, with the installed command by name, as typed
  in a terminal: `tdrums --sync` or `npx -y @gfargo/tdrums@latest --sync`.
  */
  readonly argv: readonly string[]
  /**
  The same, with the installed command's full path, for a tmux pane, whose
  shell may have a different PATH.
  */
  readonly run: readonly string[]
  readonly source: 'installed' | 'npx'
  /**
  The installed command's full path.
  */
  readonly path?: string
  readonly leads: boolean
  /**
  Waits for the leader to start before it starts, so the leader sets the
  tempo.
  */
  readonly follows: boolean
}

export type CommandOptions = {
  /**
  Flags for every app, from after `--`, without the tempo and `--midi`.
  */
  readonly passThrough?: readonly string[]
  /**
  The tempo, for the leader alone.
  */
  readonly tempo?: string
  /**
  The value of `--midi` for an app, or nothing to leave the flag out, as
  for a version that would stop on it.
  */
  readonly midiFor?: (app: App) => string | undefined
  /**
  The app to tell that a MIDI controller plays it first.
  */
  readonly playsFirst?: App | undefined
  /**
  The apps with a fader each, from the left.
  */
  readonly mixer?: readonly App[]
  /**
  The apps that take turns at a MIDI controller, which goes over `--sync`.
  */
  readonly turns?: readonly App[]
  /**
  The scale every app plays in.
  */
  readonly key?: string | undefined
  readonly which: Which
}

/**
The words that start an app, before any flags.
*/
export const launchOf = (
  app: App,
  which: Which
): Pick<AppCommand, 'argv' | 'run' | 'source' | 'path'> => {
  const found = which(app.bin)
  if (found === undefined) {
    const npx = ['npx', '-y', `${app.packageName}@latest`]
    return { argv: npx, run: npx, source: 'npx' }
  }

  return { argv: [app.bin], run: [found], source: 'installed', path: found }
}

/**
The command each app in the jam starts with: its installed command if one
is on PATH, otherwise the latest version through npx. Each takes `--sync`
if it has it, then its own `--midi`, then the flags from after `--`, and
the leader takes the tempo. The app picked to be played first is told so by a
variable, set as a shell sets one, in front of the command.
*/
export const appCommands = (
  lineup: Lineup,
  {
    passThrough = [],
    tempo,
    midiFor,
    playsFirst,
    mixer = [],
    turns = [],
    key,
    which,
  }: CommandOptions
): AppCommand[] => {
  const leader = leaderOf(lineup)
  return jamApps(lineup).map((app) => {
    const launch = launchOf(app, which)
    const leads = app === leader
    const midi = midiFor?.(app)
    const joins = app.sync || (app.syncsForTurns && turns.includes(app))
    const flags = [
      ...(joins ? ['--sync'] : []),
      ...(midi === undefined ? [] : ['--midi', midi]),
      ...passThrough,
      ...(leads && tempo !== undefined ? ['--tempo', tempo] : []),
    ]
    const fader = mixer.indexOf(app) + 1
    const before = [
      // The first takes the first number by itself.
      ...(app.copy > 1 ? [`${COPY_VARIABLE}=${app.copy}`] : []),
      ...(app === playsFirst
        ? [`${FIRST_APP}=${app.bin}${app.copy > 1 ? `-${app.copy}` : ''}`]
        : []),
      // The first is every app's own when nobody says.
      ...(fader > 1 ? [`${FADER}=${fader}`] : []),
      ...(key === undefined ? [] : [`${KEY_VARIABLE}=${key}`]),
    ]
    return {
      app,
      ...launch,
      argv: [...before, ...launch.argv, ...flags],
      run: [...before, ...launch.run, ...flags],
      leads,
      follows: leader !== undefined && !leads && joins,
    }
  })
}

const SAFE_WORD = /^[\w%+,\-.\/:=@]+$/v

/**
A word as a POSIX shell reads it back: as it is when it's plain, otherwise
in single quotes.
*/
export const shellQuote = (word: string): string =>
  SAFE_WORD.test(word) ? word : `'${word.replaceAll("'", String.raw`'\''`)}'`

/**
A command as a shell reads it. In a variable set in front of it only the value
is quoted, or it would be taken for the command.
*/
export const shellLine = (argv: readonly string[]): string =>
  argv
    .map((word) => {
      const name = /^[A-Z_]+=/v.exec(word)?.[0] ?? ''
      return name + (word === name ? '' : shellQuote(word.slice(name.length)))
    })
    .join(' ')

/**
How long a follower waits for the leader's beat before starting anyway:
long enough for npx to fetch the leader the first time.
*/
export const LEADER_WAIT_SECONDS = 120

export type ScriptOptions = {
  /**
  The shared beat's socket, which appears once the leader is up.
  */
  readonly syncAddress?: string
  readonly leaderTitle?: string
  /**
  Use `run` (full paths) rather than `argv`.
  */
  readonly fullPaths?: boolean
}

/**
The script a pane or a new tab runs with `sh -c`. A follower waits for the
leader's socket first, and an app that stops with an error keeps its pane
open until Enter, so its message can be read. Quitting with Ctrl+C closes
the pane.
*/
export const paneScript = (
  command: AppCommand,
  { syncAddress, leaderTitle, fullPaths = true }: ScriptOptions = {}
): string => {
  const lines: string[] = []
  if (syncAddress !== undefined && command.follows) {
    const tries = LEADER_WAIT_SECONDS * 5
    lines.push(
      `if [ ! -S ${shellQuote(syncAddress)} ]; then echo ${shellQuote(`Waiting for ${leaderTitle ?? 'the leader'} to start the beat...`)}; fi`,
      `i=0; while [ ! -S ${shellQuote(syncAddress)} ] && [ "$i" -lt ${tries} ]; do sleep 0.2; i=$((i+1)); done`
    )
  }

  lines.push(
    shellLine(fullPaths ? command.run : command.argv),
    'status=$?',
    `if [ "$status" -ne 0 ] && [ "$status" -ne 130 ]; then echo; echo ${shellQuote(`${command.app.title} stopped (exit code `)}"$status"').'; echo 'Press Enter to close this pane.'; read -r _; fi`
  )
  return lines.join('\n')
}
