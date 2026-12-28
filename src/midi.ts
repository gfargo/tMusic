import { spawn } from 'node:child_process'
import { andList } from '@gfargo/tsoundkit/help-text'
import { findApp, type App } from './apps.js'
import { jamApps, type Lineup } from './lineup.js'

/**
What the apps call every device, and none.
*/
export const MIDI_AUTO = 'auto'
export const MIDI_OFF = 'off'

/**
A value for `--midi` as the apps read it: `OFF` is `off`, and a device's
name stays as it's typed.
*/
export const midiDevices = (value: string): string => {
  const word = value.trim().toLowerCase()
  return word === MIDI_AUTO || word === MIDI_OFF ? word : value
}

/**
Which app plays the keys when nobody says: the first of these in the jam.
The apps that play notes come before the ones that play hits.
*/
const KEYS_ORDER = ['piano', 'synth', 'bass', 'band', 'sampler', 'drums']

/**
Whether an app takes `--midi`: yes, no, or nothing when it couldn't be asked.
*/
export type MidiSupport = boolean | undefined

/**
Ask an app, started with these words, whether it takes `--midi`.
*/
export type AskMidi = (
  argv: readonly string[],
  source: 'installed' | 'npx'
) => Promise<MidiSupport>

/**
What was asked of MIDI, on the command line or by the last jam.
*/
export type MidiRequest = {
  /**
  `--midi`: `auto`, `off` or part of a device's name.
  */
  readonly midi?: string | undefined
  /**
  `--midi-keys`: the app that plays the keys.
  */
  readonly midiKeys?: string | undefined
  /**
  A `--midi` from after `--`: the same value for every app.
  */
  readonly everyApp?: string | undefined
}

export type MidiPlan = {
  /**
  The devices to listen to: `auto` or part of a name, or `off` for no MIDI.
  */
  readonly devices: string
  /**
  The app that plays the keys. None when MIDI is off, when every app gets
  it, or when no app here takes it.
  */
  readonly keys?: App
  readonly everyApp: boolean
  /**
  The value of `--midi` for an app, or nothing to leave the flag out.
  */
  readonly valueFor: (app: App) => string | undefined
}

/**
The value `--midi` has for one app. This is the one place that decides it.

An app can only take every device, a device by name, or none, so the app
with the keys gets the whole controller, pads and knobs too. Once the apps
can listen to one part of a controller, the pads go to tDrums (or tSampler)
and the knobs to tFx from here.
*/
const midiValue = (
  app: App,
  { devices, keys, everyApp }: Omit<MidiPlan, 'valueFor'>
): string => (everyApp || app === keys ? devices : MIDI_OFF)

/**
Why a request for MIDI can't be met, or nothing when it can.
*/
export const midiProblem = (
  lineup: Lineup,
  { midi, midiKeys, everyApp }: MidiRequest
): string | undefined => {
  for (const value of [midi, everyApp]) {
    if (value?.trim() === '') {
      return '--midi must be auto, off or part of a MIDI device name'
    }
  }

  if (everyApp !== undefined && (midi ?? midiKeys) !== undefined) {
    return `--midi after -- goes to every app, so it can't be used with ${midi === undefined ? '--midi-keys' : '--midi'} before it. Use one or the other.`
  }

  if (midiKeys === undefined) {
    return undefined
  }

  const names = lineup.apps.map((app) => app.name)
  const app = findApp(midiKeys)
  if (app !== undefined && names.includes(app.name)) {
    return undefined
  }

  const why =
    app === undefined
      ? `there's no app called ${midiKeys}`
      : jamApps(lineup).includes(app)
        ? `${app.title} has no keys to play`
        : `${app.title} isn't in this jam`
  return `--midi-keys must name an app that plays in the jam (${names.join(', ')}): ${why}.`
}

/**
Who gets MIDI. One app plays the keys: the one named, or the first in the
usual order that takes `--midi`. Every other app is told `off`, and an app
that doesn't take the flag isn't given it.
*/
export const planMidi = (
  lineup: Lineup,
  { midi, midiKeys, everyApp }: MidiRequest,
  support: ReadonlyMap<App, MidiSupport>
): MidiPlan => {
  const devices = midiDevices(everyApp ?? midi ?? MIDI_AUTO)
  const candidates =
    midiKeys === undefined
      ? KEYS_ORDER.map((name) => findApp(name)!)
      : [findApp(midiKeys)!]
  const keys =
    everyApp !== undefined || devices === MIDI_OFF
      ? undefined
      : candidates.find(
          (app) => lineup.apps.includes(app) && support.get(app) === true
        )
  const plan = {
    devices,
    ...(keys !== undefined && { keys }),
    everyApp: everyApp !== undefined,
  }
  return {
    ...plan,
    valueFor: (app) =>
      support.get(app) === true ? midiValue(app, plan) : undefined,
  }
}

const devicesText = (devices: string): string =>
  devices === MIDI_AUTO
    ? 'every MIDI device'
    : `MIDI devices with "${devices}" in their name`

const titles = (apps: readonly App[]): string =>
  andList(apps.map((app) => app.title))

const has = (apps: readonly App[]): string =>
  apps.length === 1 ? 'has' : 'have'
const start = (apps: readonly App[]): string =>
  apps.length === 1 ? 'it starts' : 'they start'

/**
Who gets MIDI, for the start-up summary.
*/
export const midiLines = (
  lineup: Lineup,
  plan: MidiPlan,
  { midiKeys }: MidiRequest,
  support: ReadonlyMap<App, MidiSupport>
): string[] => {
  const apps = jamApps(lineup)
  const takers = apps.filter((app) => support.get(app) === true)
  const without = apps.filter((app) => support.get(app) === false)
  const unknown = apps.filter((app) => support.get(app) === undefined)
  const who = (): string => {
    if (plan.devices === MIDI_OFF) {
      return 'off for the whole jam'
    }

    if (takers.length === 0) {
      return 'no app here is known to take --midi, so none is given it'
    }

    if (plan.everyApp) {
      return `${titles(takers)} ${takers.length === 1 ? 'listens' : 'all listen'} to ${devicesText(plan.devices)} (--midi after --)`
    }

    if (plan.keys === undefined) {
      return midiKeys === undefined
        ? 'off, as no app here that plays keys takes --midi'
        : `off, as ${findApp(midiKeys)!.title} was picked for the keys and isn't known to take --midi`
    }

    const others = takers.length > 1 ? ', and the other apps have it off' : ''
    const choose =
      midiKeys === undefined && lineup.apps.length > 1
        ? '. --midi-keys picks another app'
        : ''
    return `${plan.keys.title} plays ${devicesText(plan.devices)}${others}${choose}`
  }

  return [
    `  MIDI: ${who()}`,
    ...(without.length > 0 && takers.length > 0 && plan.devices !== MIDI_OFF
      ? [
          `  (${titles(without)} ${has(without)} no --midi in this version, so ${start(without)} without it)`,
        ]
      : []),
    ...(unknown.length > 0
      ? [
          `  (couldn't tell whether ${titles(unknown)} ${unknown.length === 1 ? 'takes' : 'take'} --midi, so ${start(unknown)} without it and may play from MIDI too)`,
        ]
      : []),
  ]
}

/**
Whether an app's help lists `--midi` as an option.
*/
export const helpHasMidi = (help: string): boolean =>
  help.split('\n').some((line) => /^--midi(?![\w\-])/v.test(line.trim()))

/**
How long an app has to print its help: npx may have to fetch it first.
*/
const ASK_SECONDS = { installed: 20, npx: 120 } as const

/**
Ask an app by reading its `--help`. That's the app's own word on the flags
it takes, whichever version is installed, and it's printed without a
terminal and without making a sound.

One that takes too long is given up on at once: stopping npx can leave the
app it started holding the output open, so waiting for that could hang.
*/
export const askMidi = async (
  [command, ...words]: readonly string[],
  source: 'installed' | 'npx',
  seconds: number = ASK_SECONDS[source]
): Promise<MidiSupport> =>
  new Promise((resolve) => {
    const child = spawn(command!, [...words, '--help'], {
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    let help = ''
    const timer = setTimeout(() => {
      child.kill()
      child.stdout.destroy()
      child.unref()
      resolve(undefined)
    }, seconds * 1000)
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (text: string) => {
      help += text
    })
    child.once('error', () => {
      clearTimeout(timer)
      resolve(undefined)
    })
    child.once('close', (code) => {
      clearTimeout(timer)
      resolve(code === 0 ? helpHasMidi(help) : undefined)
    })
  })
