/**
The apps tmusic can start, with what it needs to know about each one: the
package and command it ships, the smallest window it draws in, and whether
it joins the shared beat (`--sync`) and takes a tempo.

The sizes are each app's own `MIN_COLUMNS` and `MIN_ROWS`: smaller than
that, the app shows a note asking for more room instead of itself.
*/
export type App = {
  /**
  The short name typed on the command line: `drums`, or `drums-2` for the
  second of two.
  */
  readonly name: string
  /**
  Which one of its kind it is, from 1.
  */
  readonly copy: number
  /**
  The command the package installs: `tdrums`.
  */
  readonly bin: string
  readonly packageName: string
  /**
  The name as the app writes it: `tDrums`.
  */
  readonly title: string
  readonly minColumns: number
  readonly minRows: number
  /**
  Takes `--sync`, to play on the beat the other apps share.
  */
  readonly sync: boolean
  /**
  Has no beat, but takes `--sync` from the version whose `--midi` takes
  `active`: only to take turns at a controller with the other apps.
  */
  readonly syncsForTurns: boolean
  /**
  Takes `--tempo`, so it can set the tempo when it leads.
  */
  readonly tempo: boolean
  /**
  What it brings to a jam, for `tmusic list`.
  */
  readonly about: string
}

const app = (
  name: string,
  title: string,
  [minColumns, minRows]: readonly [number, number],
  {
    about,
    sync = true,
    tempo = true,
    syncsForTurns = false,
  }: {
    about: string
    sync?: boolean
    tempo?: boolean
    syncsForTurns?: boolean
  }
): App => ({
  name,
  copy: 1,
  bin: `t${name}`,
  packageName: `@gfargo/t${name}`,
  title,
  minColumns,
  minRows,
  sync,
  syncsForTurns,
  tempo,
  about,
})

/**
Every app, in the order `tmusic list` shows them. tFx is last: it is the
shared reverb and echo, and joins every jam unless `--no-fx` says not to.
*/
export const APPS: readonly App[] = [
  app('drums', 'tDrums', [44, 18], { about: 'Drum pads and a step grid' }),
  app('piano', 'tPiano', [44, 12], { about: 'A piano with a looper' }),
  app('bass', 'tBass', [46, 20], {
    about: 'A bass line with a filter to sweep',
  }),
  app('band', 'tBand', [56, 18], {
    about: 'Drums, bass, chords and lead, locked to a key',
  }),
  // The sampler cuts and plays slices: it has no beat to share.
  app('sampler', 'tSampler', [50, 16], {
    about: 'Record and chop sounds into slices',
    sync: false,
    syncsForTurns: true,
    tempo: false,
  }),
  app('synth', 'tSynth', [40, 18], { about: 'Leads, pads and an arpeggiator' }),
  // It listens to the others and plays on them, with no beat of its own.
  app('guide', 'tGuide', [40, 14], {
    about: 'The chord now, and the chords that go next',
    tempo: false,
  }),
  // The effects follow the beat, for its echo, but never leads it.
  app('fx', 'tFx', [56, 18], {
    about: 'One reverb, echo and master for every app',
    tempo: false,
  }),
]

export const FX_NAME = 'fx'

/**
The app that plays its chords on another one.
*/
export const GUIDE_NAME = 'guide'

/**
The most of one app in a jam, as tSoundKit numbers them.
*/
export const MOST_COPIES = 9

/**
Whether a jam can have two of an app. There is one tFx for everyone, and a
second tGuide would say the same as the first.
*/
export const canRepeat = ({ name }: App): boolean =>
  name !== FX_NAME && name !== GUIDE_NAME

const copies = new Map<string, App>()

/**
The second of an app, the third and so on: the same one each time it is asked
for, as apps are told apart by which object they are.
*/
const copyOf = (first: App, copy: number): App => {
  const name = `${first.name}-${copy}`
  const made = copies.get(name) ?? {
    ...first,
    name,
    copy,
    title: `${first.title} ${copy}`,
  }
  copies.set(name, made)
  return made
}

/**
The app a word names: its short name (`drums`), its command (`tdrums`), its
title in any case (`tDrums`) or its package (`@gfargo/tdrums`). `drums-2` is
the second tDrums.
*/
export const findApp = (word: string): App | undefined => {
  const { typed = '', number } =
    /^(?:@gfargo\/)?(?<typed>.*?)(?:-(?<number>[1-9]))?$/v.exec(
      word.toLowerCase()
    )?.groups ?? {}
  const first = APPS.find((each) => each.name === typed || each.bin === typed)
  const copy = Number(number ?? 1)
  return first === undefined || copy === 1
    ? first
    : canRepeat(first)
      ? copyOf(first, copy)
      : undefined
}

/**
The first of its kind: tDrums for the second tDrums.
*/
export const firstOf = (one: App): App =>
  APPS.find(({ bin }) => bin === one.bin) ?? one

export const appNamed = (name: string): App => {
  const found = findApp(name)
  if (found === undefined) {
    throw new Error(`No app named ${name}`)
  }

  return found
}
