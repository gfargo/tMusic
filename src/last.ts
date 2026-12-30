import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { configDirectory } from '@gfargo/tsoundkit/settings'
import { findApp } from './apps.js'
import { FX_PLACES, type FxPlace } from './layout.js'
import { appWord } from './lineup.js'

/**
The last jam, for `tmusic again`, and where it's running, for `tmusic stop`.
*/
export type LastJam = {
  readonly version: 1
  /**
  The apps besides tFx, by short name, in order.
  */
  readonly apps: readonly string[]
  readonly fx: boolean
  readonly fxAt: FxPlace
  readonly tempo?: string
  /**
  `--midi`, `--midi-keys`, `--midi-pads` and `--midi-knobs` as typed, when
  they were.
  */
  readonly midi?: string
  readonly midiKeys?: string
  readonly midiPads?: string
  readonly midiKnobs?: string
  readonly key?: string
  /**
  The flags from after `--`, as typed (the tempo is kept on its own).
  */
  readonly passThrough: readonly string[]
  readonly tmux: boolean
  readonly open: boolean
  /**
  Where tmux runs it, while it might still be running.
  */
  readonly running?: {
    readonly session: string
    readonly windowId: string
    readonly made: 'session' | 'window'
  }
  readonly startedAt: string
}

export const LAST_JAM_FILE = 'last-jam.json'

/**
Where the last jam is kept: next to tmusic's settings, in tSoundKit's
shared config folder (`~/.config/tmusic` on Linux, `~/Library/Application
Support/tmusic` on macOS, `%APPDATA%\tmusic` on Windows).
*/
export const lastJamPath = (environment?: NodeJS.ProcessEnv): string =>
  path.join(
    configDirectory(
      'tmusic',
      environment === undefined ? undefined : { environment }
    ),
    LAST_JAM_FILE
  )

const isStringList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((each) => typeof each === 'string')

const isRunning = (value: unknown): boolean => {
  if (value === undefined) {
    return true
  }

  if (typeof value !== 'object' || value === null) {
    return false
  }

  const running = value as Record<string, unknown>
  return (
    typeof running['session'] === 'string' &&
    typeof running['windowId'] === 'string' &&
    (running['made'] === 'session' || running['made'] === 'window')
  )
}

/**
Check a jam read back from the file. Nothing if it isn't one.
*/
export const parseLastJam = (value: unknown): LastJam | undefined => {
  if (typeof value !== 'object' || value === null) {
    return undefined
  }

  const jam = value as Record<string, unknown>
  const { apps } = jam
  const lineupOk =
    isStringList(apps) &&
    apps.length > 0 &&
    apps.every((name) => findApp(name) !== undefined)
  const flagsOk =
    typeof jam['fx'] === 'boolean' &&
    FX_PLACES.includes(jam['fxAt'] as FxPlace) &&
    isStringList(jam['passThrough']) &&
    typeof jam['tmux'] === 'boolean' &&
    typeof jam['open'] === 'boolean' &&
    ['tempo', 'midi', 'midiKeys', 'midiPads', 'midiKnobs', 'key'].every(
      (name) => jam[name] === undefined || typeof jam[name] === 'string'
    )
  if (!lineupOk || !flagsOk || jam['version'] !== 1) {
    return undefined
  }

  return isRunning(jam['running']) ? (jam as unknown as LastJam) : undefined
}

export type ReadResult =
  | { readonly ok: true; readonly jam: LastJam }
  | { readonly ok: false; readonly problem: 'none' | 'broken' }

export const readLastJam = (file: string): ReadResult => {
  let text: string
  try {
    text = fs.readFileSync(file, 'utf8')
  } catch {
    return { ok: false, problem: 'none' }
  }

  try {
    const jam = parseLastJam(JSON.parse(text))
    return jam === undefined
      ? { ok: false, problem: 'broken' }
      : { ok: true, jam }
  } catch {
    return { ok: false, problem: 'broken' }
  }
}

/**
Keep the jam, replacing the last one. The file is written whole, then
moved into place, so a jam cut short never leaves half a file.
*/
export const writeLastJam = (file: string, jam: LastJam): void => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const temporary = `${file}.${process.pid}.tmp`
  fs.writeFileSync(temporary, `${JSON.stringify(jam, undefined, 2)}\n`)
  fs.renameSync(temporary, file)
}

/**
The command line that starts this jam again, for messages.
*/
export const jamWords = (jam: LastJam): string[] => [
  ...jam.apps.map((name) => appWord(name)),
  ...(jam.fx ? [] : ['--no-fx']),
  ...(jam.fxAt === 'auto' ? [] : ['--fx-at', jam.fxAt]),
  ...(jam.tempo === undefined ? [] : ['--tempo', jam.tempo]),
  ...(jam.midi === undefined ? [] : ['--midi', jam.midi]),
  ...(jam.midiKeys === undefined ? [] : ['--midi-keys', jam.midiKeys]),
  ...(jam.midiPads === undefined ? [] : ['--midi-pads', jam.midiPads]),
  ...(jam.midiKnobs === undefined ? [] : ['--midi-knobs', jam.midiKnobs]),
  ...(jam.key === undefined ? [] : ['--key', jam.key]),
  ...(jam.tmux ? [] : ['--no-tmux']),
  ...(jam.passThrough.length > 0 ? ['--', ...jam.passThrough] : []),
]

/**
Words with flags added before any `--`, so they stay tmusic's own.
*/
export const withFlags = (
  words: readonly string[],
  flags: readonly string[]
): string[] => {
  const at = words.indexOf('--')
  return at === -1
    ? [...words, ...flags]
    : [...words.slice(0, at), ...flags, ...words.slice(at)]
}
