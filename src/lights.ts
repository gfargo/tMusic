import fs from 'node:fs'
import path from 'node:path'
import { settingsPath } from '@gfargo/tsoundkit/settings'

/**
Whether the apps may use a controller's screen and lights: tSoundKit keeps
that in its own settings file, which every app reads as it starts.
*/
export const lightsFile = (): string => settingsPath('tsoundkit')

const readFile = (file: string): Record<string, unknown> => {
  let text: string
  try {
    text = fs.readFileSync(file, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return {}
    }

    throw error
  }

  const settings: unknown = JSON.parse(text)
  if (
    typeof settings !== 'object' ||
    settings === null ||
    Array.isArray(settings)
  ) {
    throw new TypeError('it holds no settings')
  }

  return settings as Record<string, unknown>
}

/**
Turn them on or off, or without a word say how they are. Returns what to
print, and the exit status.
*/
export const lightsCommand = (
  words: readonly string[],
  file: string = lightsFile()
): { readonly text: string; readonly status: 0 | 1 | 2 } => {
  const [word] = words
  if (
    words.length > 1 ||
    (word !== undefined && word !== 'on' && word !== 'off')
  ) {
    return { text: 'tmusic lights takes on or off', status: 2 }
  }

  try {
    const settings = readFile(file)
    if (word === undefined) {
      const isOff = settings['midiLights'] === false
      return {
        text: isOff
          ? 'Off: the apps leave a controller’s screen and pads alone. tmusic lights on turns them on'
          : 'On: the apps use the screen and pads of a controller that has them (a Launchkey MK3). tmusic lights off turns them off',
        status: 0,
      }
    }

    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(
      file,
      `${JSON.stringify({ ...settings, midiLights: word === 'on' }, undefined, 2)}\n`
    )
    return {
      text: `A controller’s screen and pads are ${word}, for apps started from now on`,
      status: 0,
    }
  } catch (error) {
    return {
      text: `Couldn’t use ${file}: ${(error as Error).message}`,
      status: 1,
    }
  }
}
