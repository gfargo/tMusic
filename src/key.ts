import {
  harmonicasFor,
  keyReason,
  parseScale,
  scaleNotes,
} from '@gfargo/tsoundkit/scales'
import { changeJamKey } from '@gfargo/tsoundkit/sync'
import { settingsPath } from '@gfargo/tsoundkit/settings'
import { readSettings, writeSetting } from './shared-settings.js'

/**
The key the jam plays in, kept in tMusic's settings file for the next one.
*/
export const keyFile = (): string => settingsPath('tmusic')

export const NO_KEY = 'off'

/**
Why a key can't be used, or nothing when it can.
*/
export const keyProblem = (key: string): string | undefined => {
  const reason =
    key.trim() === ''
      ? 'must be a scale, or off for none'
      : key === NO_KEY
        ? undefined
        : keyReason(key)
  return reason === undefined ? undefined : `The key ${reason}`
}

/**
The key for a new jam: the one asked for, or the one kept. Its name, or
nothing for none.
*/
export const jamKey = (
  asked: string | undefined,
  file: string = keyFile()
): string | undefined => {
  if (asked !== undefined) {
    return parseScale(asked)?.name
  }

  try {
    const kept = readSettings(file)['key']
    return typeof kept === 'string' ? parseScale(kept)?.name : undefined
  } catch {
    return undefined
  }
}

/**
What a key is: its name, its notes, and the harmonicas that play along.
*/
export const keyLine = (key: string): string => {
  const scale = parseScale(key)
  if (scale === undefined) {
    return key
  }

  const harps = harmonicasFor(scale)
  return `${scale.name} (${scaleNotes(scale).join(' ')})${
    harps.length === 0
      ? ''
      : `. ${harps.length === 1 ? 'Harmonica' : 'Harmonicas'} with every note: ${harps.join(', ')}`
  }`
}

type KeyDeps = {
  readonly file?: string
  readonly change?: (key: string) => Promise<string | undefined>
}

/**
Change the key of the jam that is running and keep it for the next, or without
a word say which it is. Returns what to print, and the exit status.
*/
export const keyCommand = async (
  words: readonly string[],
  { file = keyFile(), change = changeJamKey }: KeyDeps = {}
): Promise<{ readonly text: string; readonly status: 0 | 1 | 2 }> => {
  const asked = words.join(' ')
  try {
    if (words.length === 0) {
      const kept = jamKey(undefined, file)
      return {
        text:
          kept === undefined
            ? 'No key: every note plays as it is. tmusic key "D celtic" keeps the jam in one'
            : `Jams start in ${keyLine(kept)}`,
        status: 0,
      }
    }

    const problem = keyProblem(asked)
    if (problem !== undefined) {
      return { text: problem, status: 2 }
    }

    const key = jamKey(asked) ?? ''
    writeSetting(file, 'key', key === '' ? NO_KEY : key)
    const heard = await change(key)
    const where =
      heard === key ? 'this jam and the next' : 'jams started from now on'
    return {
      text:
        key === ''
          ? `No key, for ${where}: every note plays as it is`
          : `${keyLine(key)}\nFor ${where}`,
      status: 0,
    }
  } catch (error) {
    return {
      text: `Couldn’t use ${file}: ${(error as Error).message}`,
      status: 1,
    }
  }
}
