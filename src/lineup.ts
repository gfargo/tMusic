import {
  APPS,
  canRepeat,
  FX_NAME,
  findApp,
  firstOf,
  MOST_COPIES,
  type App,
} from './apps.js'

export type Preset = {
  readonly name: string
  readonly apps: readonly string[]
  readonly about: string
}

/**
Line-ups with a name. Each one is a set of apps that make sense together:
the first leads the beat, so it's the one that keeps time.
*/
export const PRESETS: readonly Preset[] = [
  {
    name: 'band',
    apps: ['drums', 'bass', 'synth'],
    about: 'A whole band, one part in each app: beat, bass line, lead',
  },
  {
    name: 'rhythm',
    apps: ['drums', 'bass'],
    about: 'A rhythm section to play over',
  },
  {
    name: 'keys',
    apps: ['piano', 'synth'],
    about: 'Piano and synth, to loop one and play the other',
  },
  {
    name: 'beats',
    apps: ['drums', 'sampler'],
    about: 'A beat, and your own sounds to chop and play over it',
  },
  {
    name: 'live',
    apps: ['band', 'piano'],
    about: 'tBand plays the backing, tPiano plays over it',
  },
  {
    name: 'learn',
    apps: ['piano', 'bass', 'guide'],
    about: 'Piano and bass, with tGuide to show which chords go next',
  },
]

export const findPreset = (word: string): Preset | undefined =>
  PRESETS.find((preset) => preset.name === word.toLowerCase())

/**
The word that names an app on the command line and nothing else: its short
name, or its command where a preset has that name, as `band` is a preset and
`tband` is tBand.
*/
export const appWord = (name: string): string =>
  findPreset(name) === undefined ? name : (findApp(name)?.bin ?? name)

export type Lineup = {
  /**
  The apps, without tFx, in the order typed. The first one that takes
  `--sync` leads.
  */
  readonly apps: readonly App[]
  readonly fx: boolean
}

export type LineupResult =
  | { readonly ok: true; readonly lineup: Lineup; readonly notes: string[] }
  | { readonly ok: false; readonly problem: string }

const distance = (a: string, b: string): number => {
  const row = Array.from({ length: b.length + 1 }, (_, index) => index)
  for (let i = 1; i <= a.length; i++) {
    let previous = row[0]!
    row[0] = i
    for (let j = 1; j <= b.length; j++) {
      const above = row[j]!
      row[j] = Math.min(
        row[j]! + 1,
        row[j - 1]! + 1,
        previous + (a[i - 1] === b[j - 1] ? 0 : 1)
      )
      previous = above
    }
  }

  return row[b.length]!
}

/**
The closest app or preset name to a mistyped word, if one is close.
*/
export const suggestion = (word: string): string | undefined => {
  const names = [
    ...APPS.map((each) => each.name),
    ...APPS.map((each) => each.bin),
    ...PRESETS.map((preset) => preset.name),
  ]
  let best: string | undefined
  let bestDistance = 3
  for (const name of names) {
    const away = distance(word.toLowerCase(), name)
    if (!(away < bestDistance)) {
      continue
    }

    best = name
    bestDistance = away
  }

  return best
}

/**
Read the words naming a jam: apps (`drums`, `tdrums`) and presets (`band`),
in any mix. An app typed twice plays twice, and one that a preset has already
plays once. tFx is added at the end unless
`fx` is false; naming `fx` adds it even then.
*/
export const readLineup = (
  words: readonly string[],
  { fx = true }: { fx?: boolean } = {}
): LineupResult => {
  const names: string[] = []
  const notes: string[] = []
  const typed = new Map<App, number>()
  for (const word of words) {
    const preset = findPreset(word)
    const found = preset === undefined ? findApp(word) : undefined
    if (preset === undefined && found === undefined) {
      const close = suggestion(word)
      return {
        ok: false,
        problem:
          `There's no app or preset called ${word}.` +
          (close === undefined ? '' : ` Did you mean ${close}?`) +
          ' Run tmusic list to see them.',
      }
    }

    const named = found === undefined ? undefined : firstOf(found)
    const times = named === undefined ? 0 : (typed.get(named) ?? 0) + 1
    if (named !== undefined) {
      typed.set(named, times)
    }

    if (named !== undefined && times > 1 && canRepeat(named)) {
      if (times > MOST_COPIES) {
        return {
          ok: false,
          problem: `A jam has room for ${MOST_COPIES} of ${named.title} at most.`,
        }
      }

      names.push(`${named.name}-${times}`)
      continue
    }

    for (const name of preset?.apps ?? [named!.name]) {
      if (names.includes(name)) {
        notes.push(
          `${name} is in the jam once already${named !== undefined && canRepeat(named) ? `; type ${appWord(name)} twice for two` : ''}`
        )
      } else {
        names.push(name)
      }
    }
  }

  const withFx = fx || names.includes(FX_NAME)
  const apps = names
    .filter((name) => name !== FX_NAME)
    .map((name) => findApp(name)!)
  if (apps.length === 0) {
    return {
      ok: false,
      problem:
        'Name at least one app or preset besides fx, such as tmusic band or tmusic drums bass. Run tmusic list to see them.',
    }
  }

  return { ok: true, lineup: { apps, fx: withFx }, notes }
}

/**
The apps in the jam with tFx, as the panes hold them.
*/
export const jamApps = (lineup: Lineup): App[] => [
  ...lineup.apps,
  ...(lineup.fx ? [findApp(FX_NAME)!] : []),
]

/**
The app that leads the beat: the first one that takes `--sync` and a tempo.
*/
export const leaderOf = (lineup: Lineup): App | undefined =>
  lineup.apps.find((each) => each.sync && each.tempo)
