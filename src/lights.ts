import { settingsPath } from '@gfargo/tsoundkit/settings'
import { readSettings, writeSetting } from './shared-settings.js'

/**
Whether the apps may use a controller's screen and lights: tSoundKit keeps
that in its own settings file, which every app reads as it starts.
*/
export const lightsFile = (): string => settingsPath('tsoundkit')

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
    if (word === undefined) {
      const isOff = readSettings(file)['midiLights'] === false
      return {
        text: isOff
          ? 'Off: the apps leave a controller’s screen and pads alone. tmusic lights on turns them on'
          : 'On: the apps use the screen and pads of a controller that has them (a Launchkey MK3). tmusic lights off turns them off',
        status: 0,
      }
    }

    writeSetting(file, 'midiLights', word === 'on')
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
