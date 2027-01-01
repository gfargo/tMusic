import { spawn } from 'node:child_process'
import { andList } from '@gfargo/tsoundkit/help-text'
import {
  findApp,
  firstOf,
  FX_NAME,
  GUIDE_NAME,
  MOST_COPIES,
  type App,
} from './apps.js'
import { jamApps, type Lineup } from './lineup.js'

/**
What the apps call every device, and none.
*/
export const MIDI_AUTO = 'auto'
export const MIDI_OFF = 'off'

/**
The parts of a controller an app can listen to, by tSoundKit's names. `keys`
takes in the pedal and the wheels.
*/
export const MIDI_PARTS = [
  'keys',
  'pads',
  'knobs',
  'faders',
  'buttons',
] as const

export type MidiPart = (typeof MIDI_PARTS)[number]

/**
The word among the parts for the keys and the buttons of the app being played,
which the device or track buttons pick: every app that takes it is in turn.
*/
const ACTIVE = 'active'

/**
The word for every part, all the time. For tmusic that is the whole device.
*/
const ALL = 'all'

/**
The word for the knobs of the app being played, in the same way.
*/
const ACTIVE_KNOBS = 'active-knobs'
const ACTIVE_PARTS: readonly MidiPart[] = ['keys', 'buttons']

const isPart = (text: string): text is MidiPart =>
  (MIDI_PARTS as readonly string[]).includes(text)

/**
What a `--midi` asks for: `auto`, `off` or part of a device's name, and the
parts of it when it names some, as in `auto:pads` or `launchkey:keys+knobs`.

This reads it as tSoundKit's `readMidiSetting` does: a device's name can have
a colon too, so what follows one is parts only when every word of it is. All
of the parts are the whole device, which any app with `--midi` can take. For
tmusic `active` is the keys and the buttons: it shares those out in turn anyway.
*/
export type MidiSetting = {
  readonly device: string
  readonly only?: readonly MidiPart[]
}

export const readMidi = (value: string): MidiSetting => {
  const colon = value.lastIndexOf(':')
  const words =
    colon === -1
      ? []
      : value
          .slice(colon + 1)
          .trim()
          .toLowerCase()
          .split('+')
  const hasParts =
    words.length > 0 &&
    words.every(
      (word) =>
        word === ALL || word === ACTIVE || word === ACTIVE_KNOBS || isPart(word)
    )
  const name = hasParts ? value.slice(0, colon).trim() : value
  const word = name.trim().toLowerCase()
  if (word === MIDI_OFF) {
    return { device: MIDI_OFF }
  }

  const device =
    word === MIDI_AUTO || (hasParts && word === '') ? MIDI_AUTO : name
  const only = MIDI_PARTS.filter(
    (part) =>
      words.includes(ALL) ||
      words.includes(part) ||
      (words.includes(ACTIVE) && ACTIVE_PARTS.includes(part)) ||
      (words.includes(ACTIVE_KNOBS) && part === 'knobs')
  )
  return hasParts && only.length < MIDI_PARTS.length
    ? { device, only }
    : { device }
}

/**
A setting as `--midi` takes it.
*/
const midiText = ({ device, only }: MidiSetting): string =>
  only === undefined || only.length === MIDI_PARTS.length
    ? device
    : `${device}:${only.join('+')}`

/**
Which app plays the keys when nobody says: the first of these in the jam.
The apps that play notes come before the ones that play hits.
*/
const KEYS_ORDER = ['piano', 'synth', 'bass', 'band', 'sampler', 'drums']

/**
What an app takes in `--midi`: `mixer` when it can take turns at one
controller, its knobs too, and has a fader of its own for how loud it is,
`active` when it can only take turns at the keys and buttons, `parts` of a controller, whole `devices` only, `none` when it has
no `--midi`, or nothing when it couldn't be asked.
*/
export type MidiSupport =
  'mixer' | 'active' | 'parts' | 'devices' | 'none' | undefined

const takesTurns = (support: MidiSupport): boolean =>
  support === 'mixer' || support === 'active'

const canSplit = (support: MidiSupport): boolean =>
  takesTurns(support) || support === 'parts'

const takesMidi = (support: MidiSupport): boolean =>
  support === 'devices' || canSplit(support)

/**
Ask an app, started with these words, what it takes in `--midi`.
*/
export type AskMidi = (
  argv: readonly string[],
  source: 'installed' | 'npx'
) => Promise<MidiSupport>

/**
The flags that pick an app for some of the parts, by their names in a request.
*/
export const MIDI_PICKS = ['midiKeys', 'midiPads', 'midiKnobs'] as const

export type MidiPick = (typeof MIDI_PICKS)[number]

/**
What each flag picks an app for, and the apps that get it when nobody says:
the first of them in the jam that can. The faders go with the knobs, as tFx can
learn either. So do the buttons when no app here has a use for them.
*/
const PICKS: Readonly<
  Record<
    MidiPick,
    {
      readonly flag: string
      readonly what: string
      readonly parts: readonly MidiPart[]
      readonly order: readonly string[]
    }
  >
> = {
  midiKeys: {
    flag: '--midi-keys',
    what: 'keys',
    parts: ['keys'],
    order: KEYS_ORDER,
  },
  midiPads: {
    flag: '--midi-pads',
    what: 'pads',
    parts: ['pads'],
    // TGuide is in a jam for its chords, which the pads light up for. TBand's
    // pads play its drums track, whichever one is selected.
    order: [GUIDE_NAME, 'drums', 'sampler', 'band'],
  },
  midiKnobs: {
    flag: '--midi-knobs',
    what: 'knobs',
    parts: ['knobs', 'faders', 'buttons'],
    order: [FX_NAME],
  },
}

/**
The flag that picks an app for a part.
*/
const pickFor = (part: MidiPart): MidiPick =>
  MIDI_PICKS.find((pick) => PICKS[pick].parts.includes(part))!

/**
What was asked of MIDI, on the command line or by the last jam. `midiKeys`,
`midiPads` and `midiKnobs` name the app each one picks.
*/
export type MidiRequest = {
  /**
  `--midi`: `auto`, `off` or part of a device's name, and maybe parts of it.
  */
  readonly midi?: string | undefined
  /**
  A `--midi` from after `--`: the same value for every app.
  */
  readonly everyApp?: string | undefined
} & Readonly<Partial<Record<MidiPick, string | undefined>>>

export type MidiPlan = {
  /**
  What the jam listens to. With parts, it listens to nothing else.
  */
  readonly setting: MidiSetting
  readonly everyApp: boolean
  /**
  The parts each app gets, or none when every app gets the same.
  */
  readonly gets: ReadonlyMap<App, readonly MidiPart[]>
  /**
  The apps that take turns at the keys and the buttons, the one played first
  at the front. Empty when one app has the keys for good.
  */
  readonly turns: readonly App[]
  /**
  The apps with a fader each for how loud they are, from the left. Empty when
  the faders go to one app.
  */
  readonly mixer: readonly App[]
  /**
  The knobs turn the app being played, in every app of `turns` that can.
  */
  readonly knobsTakeTurns: boolean
  /**
  The apps can share a device: Windows lets only one open it.
  */
  readonly canShare: boolean
  /**
  The value of `--midi` for an app, or nothing to leave the flag out.
  */
  readonly valueFor: (app: App) => string | undefined
}

/**
The apps a flag can pick: any with something to play, and tFx for the knobs.
TGuide has only pads.
*/
const pickable = (lineup: Lineup, pick: MidiPick): readonly App[] =>
  pick === 'midiPads'
    ? lineup.apps
    : (pick === 'midiKnobs' ? jamApps(lineup) : lineup.apps).filter(
        ({ name }) => name !== GUIDE_NAME
      )

/**
Why a request for MIDI can't be met, or nothing when it can.
*/
export const midiProblem = (
  lineup: Lineup,
  request: MidiRequest
): string | undefined => {
  const { midi, everyApp } = request
  for (const value of [midi, everyApp]) {
    if (value?.trim() === '') {
      return '--midi must be auto, off or part of a MIDI device name'
    }

    // What follows `auto:` can't be a name, so it's a part that isn't one.
    if (value !== undefined && /^\s*auto:/iv.test(readMidi(value).device)) {
      return `--midi can only listen to ${MIDI_PARTS.join(', ')}, joined by +, as in auto:keys+pads, not ${value.trim()}`
    }
  }

  const picks = MIDI_PICKS.filter((pick) => request[pick] !== undefined)
  if (everyApp !== undefined && (midi !== undefined || picks.length > 0)) {
    return `--midi after -- goes to every app, so it can't be used with ${midi === undefined ? PICKS[picks[0]!].flag : '--midi'} before it. Use one or the other.`
  }

  for (const pick of picks) {
    const typed = request[pick]!
    const apps = pickable(lineup, pick)
    const app = findApp(typed)
    if (app === undefined || !apps.includes(app)) {
      const why =
        app === undefined
          ? `there's no app called ${typed}`
          : jamApps(lineup).includes(app)
            ? `${app.title} has no ${PICKS[pick].what} to play`
            : `${app.title} isn't in this jam`
      return `${PICKS[pick].flag} must name an app that plays in the jam (${apps.map((each) => each.name).join(', ')}): ${why}.`
    }
  }

  return undefined
}

/**
Which app gets which parts. This is the one place that decides it.

The keys, the pads and the knobs each go to the app picked for them, or the
first in the usual order. What no app can take on its own stays with the app
that plays the keys. An app that can't listen to only some parts hears them
all, so when that's the one with the keys, it gets the whole controller and
no other app gets any.
*/
const shareOut = (
  lineup: Lineup,
  request: MidiRequest,
  support: ReadonlyMap<App, MidiSupport>,
  {
    only,
    canShare,
  }: { readonly only: MidiSetting['only']; readonly canShare: boolean }
): Map<App, readonly MidiPart[]> => {
  const wanted = only ?? MIDI_PARTS
  const splits = (app: App): boolean => canSplit(support.get(app))
  const choose = (
    pick: MidiPick,
    able: (app: App) => boolean
  ): App | undefined => {
    const named = request[pick]
    return (named === undefined ? PICKS[pick].order : [named])
      .map((name) => findApp(name)!)
      .find((app) => pickable(lineup, pick).includes(app) && able(app))
  }

  const keys = choose('midiKeys', (app) =>
    only === undefined
      ? support.get(app) === 'devices' || splits(app)
      : splits(app)
  )
  // The buttons work the loop of the app being played, in a version that knows
  // them.
  const loops = (app: App | undefined): boolean =>
    app !== undefined && takesTurns(support.get(app))
  const buttons = loops(keys) ? keys : lineup.apps.find((app) => loops(app))
  const ownerOf = (part: MidiPart): App | undefined => {
    if (part === 'keys') {
      return keys
    }

    return (
      (part === 'buttons' ? buttons : undefined) ??
      choose(pickFor(part), splits) ??
      keys
    )
  }

  // One app for all of it.
  if (
    !canShare ||
    (only === undefined && keys !== undefined && !splits(keys))
  ) {
    const owner = ownerOf(wanted[0]!)
    return new Map(owner === undefined ? [] : [[owner, wanted]])
  }

  const gets = new Map<App, readonly MidiPart[]>()
  for (const part of wanted) {
    const owner = ownerOf(part)
    if (owner !== undefined) {
      gets.set(owner, [...(gets.get(owner) ?? []), part])
    }
  }

  return gets
}

/**
The apps that take turns at the keys, when the one that has them and another
can, and the jam listens to both the keys and the buttons that switch. With
tGuide even one on its own is in turn: that is the app its chords play on.
*/
const takeTurns = (
  lineup: Lineup,
  gets: ReadonlyMap<App, readonly MidiPart[]>,
  support: ReadonlyMap<App, MidiSupport>
): readonly App[] => {
  const first = [...gets].find(([, parts]) =>
    ACTIVE_PARTS.every((part) => parts.includes(part))
  )?.[0]
  const able = lineup.apps.filter(
    (app) => (app.sync || app.syncsForTurns) && takesTurns(support.get(app))
  )
  const fewest = lineup.apps.some(({ name }) => name === GUIDE_NAME) ? 1 : 2
  return first !== undefined && able.includes(first) && able.length >= fewest
    ? [first, ...able.filter((app) => app !== first)]
    : []
}

/**
Whether the faders are a mixer, with one for each app that has a volume, and
the knobs go with the keys. They do unless an app was picked for them. TFx
keeps the knobs when it's in the jam, and hears the faders too, for the ones it
was taught.
*/
const mix = (
  lineup: Lineup,
  shares: ReadonlyMap<App, readonly MidiPart[]>,
  {
    support,
    turns,
    picked,
    canShare,
  }: {
    readonly support: ReadonlyMap<App, MidiSupport>
    readonly turns: readonly App[]
    readonly picked: boolean
    readonly canShare: boolean
  }
): Pick<MidiPlan, 'mixer' | 'knobsTakeTurns'> => {
  const holderOf = (part: MidiPart) =>
    [...shares].find(([, parts]) => parts.includes(part))?.[0]
  const mixes = (app: App) => support.get(app) === 'mixer'
  const mixer =
    canShare && !picked && holderOf('faders') !== undefined
      ? lineup.apps.filter((app) => mixes(app))
      : []
  const knobs = holderOf('knobs')
  return {
    // One alone has them all as it is.
    mixer: mixer.length > 1 ? mixer : [],
    knobsTakeTurns:
      canShare &&
      !picked &&
      knobs !== undefined &&
      knobs.name !== FX_NAME &&
      turns.some((app) => mixes(app)),
  }
}

/**
The shares without the parts that no single app has.
*/
const withoutMixed = (
  shares: ReadonlyMap<App, readonly MidiPart[]>,
  { mixer, knobsTakeTurns }: Pick<MidiPlan, 'mixer' | 'knobsTakeTurns'>
): ReadonlyMap<App, readonly MidiPart[]> =>
  new Map(
    [...shares]
      .map(([app, parts]): [App, readonly MidiPart[]] => [
        app,
        parts.filter(
          (part) =>
            !(
              (part === 'knobs' && knobsTakeTurns) ||
              (part === 'faders' && mixer.length > 0 && app.name !== FX_NAME)
            )
        ),
      ])
      .filter(([, parts]) => parts.length > 0)
  )

/**
Who gets MIDI. An app with none of it is told `off`, and one that doesn't
take the flag isn't given it.
*/
export const planMidi = (
  lineup: Lineup,
  request: MidiRequest,
  support: ReadonlyMap<App, MidiSupport>,
  platform: NodeJS.Platform
): MidiPlan => {
  const setting = readMidi(request.everyApp ?? request.midi ?? MIDI_AUTO)
  const everyApp = request.everyApp !== undefined
  const canShare = platform !== 'win32'
  const isShared = !everyApp && setting.device !== MIDI_OFF
  const shares = isShared
    ? shareOut(lineup, request, support, { only: setting.only, canShare })
    : new Map<App, readonly MidiPart[]>()
  const turns = canShare ? takeTurns(lineup, shares, support) : []
  const { mixer, knobsTakeTurns } = mix(lineup, shares, {
    support,
    turns,
    picked: request.midiKnobs !== undefined,
    canShare: isShared && canShare,
  })
  const gets = withoutMixed(shares, { mixer, knobsTakeTurns })
  return {
    setting,
    everyApp,
    gets,
    turns,
    mixer,
    knobsTakeTurns,
    canShare,
    valueFor(app) {
      const takes = support.get(app)
      if (takes === undefined || takes === 'none') {
        return undefined
      }

      if (everyApp) {
        // Every part by name: an app told no more than the device takes turns
        // with the others.
        if (
          setting.only === undefined &&
          setting.device !== MIDI_OFF &&
          takesTurns(takes)
        ) {
          return `${setting.device}:${MIDI_PARTS.join('+')}`
        }

        // It would take the parts for a device's name.
        return !canSplit(takes) && setting.only !== undefined
          ? MIDI_OFF
          : midiText(setting)
      }

      const held = gets.get(app)
      const only = mixer.includes(app)
        ? MIDI_PARTS.filter(
            (part) => part === 'faders' || held?.includes(part) === true
          )
        : held
      if (turns.includes(app)) {
        const always = (only ?? []).filter(
          (part) => !ACTIVE_PARTS.includes(part)
        )
        return `${setting.device}:${[
          ...always,
          ACTIVE,
          ...(knobsTakeTurns && support.get(app) === 'mixer'
            ? [ACTIVE_KNOBS]
            : []),
        ].join('+')}`
      }

      return only === undefined
        ? MIDI_OFF
        : midiText({ device: setting.device, only })
    },
  }
}

const devicesText = (device: string): string =>
  device === MIDI_AUTO
    ? 'every MIDI device'
    : `MIDI devices with "${device}" in their name`

const partsText = (parts: readonly MidiPart[]): string =>
  `the ${andList(parts)}`

const titles = (apps: readonly App[]): string =>
  andList(apps.map((app) => app.title))

const has = (apps: readonly App[]): string =>
  apps.length === 1 ? 'has' : 'have'
const start = (apps: readonly App[]): string =>
  apps.length === 1 ? 'it starts' : 'they start'

const CANT_SPLIT = "can't listen to only part of a controller in this version"

/**
Why an app that was to get some parts didn't, when `holder` got them instead,
or no app did.
*/
const whyNot = (
  app: App,
  holder: App | undefined,
  support: ReadonlyMap<App, MidiSupport>,
  canShare: boolean
): string => {
  if (!canShare) {
    return 'only one app can open a MIDI device on Windows'
  }

  switch (support.get(app)) {
    case 'mixer':
    case 'active':
    case 'parts': {
      return `${(holder ?? app).title} ${CANT_SPLIT}`
    }

    case 'devices': {
      return `${app.title} ${CANT_SPLIT}`
    }

    case 'none':
    case undefined: {
      return `${app.title} isn't known to take --midi`
    }
  }
}

/**
What became of each pick that wasn't met, and why the usual apps for the pads
and knobs went without when some app here can share a controller.
*/
const pickNotes = (
  lineup: Lineup,
  { setting, gets, canShare }: MidiPlan,
  request: MidiRequest,
  support: ReadonlyMap<App, MidiSupport>
): string[] => {
  const wanted = setting.only ?? MIDI_PARTS
  const kinds = new Set(support.values())
  const someSplit = canShare && [...kinds].some((kind) => canSplit(kind))
  const notes: string[] = []
  // Parts that stay with the keys, by the reason why.
  const stays = new Map<string, string[]>()
  for (const pick of MIDI_PICKS) {
    const { flag, what, parts, order } = PICKS[pick]
    const named = request[pick]
    // The first part it picks for: the buttons can go elsewhere.
    const asked = parts.find((part) => wanted.includes(part))
    const holder = [...gets].find(
      ([, held]) => asked !== undefined && held.includes(asked)
    )?.[0]
    if (asked === undefined) {
      if (named !== undefined) {
        notes.push(
          `${flag} goes unused, as --midi ${midiText(setting)} leaves the ${what} out`
        )
      }
    } else if (named === undefined) {
      const usual = order
        .map((name) => findApp(name)!)
        .find((app) => pickable(lineup, pick).includes(app))
      // One without `--midi` has a line of its own in the summary.
      const isTaker = usual !== undefined && takesMidi(support.get(usual))
      if (someSplit && isTaker && pick !== 'midiKeys' && usual !== holder) {
        const why = `${whyNot(usual, holder, support, canShare)}, so ${holder === undefined ? 'no app' : holder.title} gets`
        stays.set(why, [...(stays.get(why) ?? []), what])
      }
    } else if (findApp(named) !== holder) {
      notes.push(
        `${flag} ${named} can't be met: ${whyNot(findApp(named)!, holder, support, canShare)}, so ${holder === undefined ? 'no app' : holder.title} gets the ${what}`
      )
    }
  }

  return [
    ...notes,
    ...[...stays].map(([why, whats]) => `${why} the ${andList(whats)}`),
  ]
}

/**
Who gets MIDI, for the start-up summary.
*/
export const midiLines = (
  lineup: Lineup,
  plan: MidiPlan,
  request: MidiRequest,
  support: ReadonlyMap<App, MidiSupport>
): string[] => {
  const apps = jamApps(lineup)
  const takers = apps.filter((app) => takesMidi(support.get(app)))
  const without = apps.filter((app) => support.get(app) === 'none')
  const unknown = apps.filter((app) => support.get(app) === undefined)
  const { setting, gets, turns } = plan
  const { device, only } = setting
  const isOff = device === MIDI_OFF
  const picked = MIDI_PICKS.some((pick) => request[pick] !== undefined)
  const canChoose = !picked && lineup.apps.length > 1

  const everyApp = (): string => {
    const able =
      only === undefined
        ? takers
        : takers.filter((app) => canSplit(support.get(app)))
    if (able.length === 0) {
      return 'off, as no app here can listen to only part of a controller (--midi after --)'
    }

    const what =
      only === undefined
        ? devicesText(device)
        : `${partsText(only)} of ${devicesText(device)}`
    const rest =
      able.length < takers.length
        ? `. The others can't listen to only part of a controller, so they have it off`
        : ''
    return `${titles(able)} ${able.length === 1 ? 'listens' : 'all listen'} to ${what} (--midi after --)${rest}`
  }

  const nobody = (): string => {
    if (only !== undefined) {
      return 'off, as no app here that could play them can listen to only part of a controller'
    }

    return request.midiKeys === undefined
      ? 'off, as no app here that plays keys takes --midi'
      : `off, as ${findApp(request.midiKeys)!.title} was picked for the keys and isn't known to take --midi`
  }

  const who = (): string => {
    if (isOff) {
      return 'off for the whole jam'
    }

    if (takers.length === 0) {
      return 'no app here is known to take --midi, so none is given it'
    }

    if (plan.everyApp) {
      return everyApp()
    }

    const [first] = gets
    if (first === undefined) {
      return nobody()
    }

    const playing = new Set([...gets.keys(), ...turns, ...plan.mixer])
    const mixed =
      plan.mixer.length > 0
        ? `; a fader each for how loud ${titles(plan.mixer)} are, from the left`
        : ''
    const others =
      takers.length > playing.size ? ', and the other apps have it off' : ''
    if (turns.length > 0) {
      const rest = [...gets].flatMap(([app, parts]) => {
        const always = parts.filter((part) => !ACTIVE_PARTS.includes(part))
        return always.length === 0
          ? []
          : [`${partsText(always)} to ${app.title}`]
      })
      return `from ${devicesText(device)}, the ${plan.knobsTakeTurns ? 'keys, knobs and buttons' : 'keys and buttons'} go to ${turns[0]!.title}${turns.length > 1 ? ` first, and the device or track buttons switch between ${titles(turns)}` : ''}${rest.map((each) => `; ${each}`).join('')}${mixed}${others}${canChoose ? '. --midi-keys picks who is first, --midi-pads and --midi-knobs who gets those' : ''}`
    }

    if (gets.size === 1 && first[1].length === MIDI_PARTS.length) {
      return `${first[0].title} plays ${devicesText(device)}${others}${canChoose ? '. --midi-keys picks another app' : ''}`
    }

    const shares = [...gets].map(
      ([app, parts], index) =>
        `${partsText(parts)} ${index === 0 ? 'go ' : ''}to ${app.title}`
    )
    return `from ${devicesText(device)}, ${shares.join('; ')}${mixed}${others}${canChoose ? '. --midi-keys, --midi-pads and --midi-knobs pick other apps' : ''}`
  }

  return [
    `  MIDI: ${who()}`,
    ...(isOff ||
    plan.everyApp ||
    takers.length === 0 ||
    (only === undefined && gets.size === 0)
      ? []
      : pickNotes(lineup, plan, request, support).map((note) => `  (${note})`)),
    ...(!isOff && without.length > 0 && takers.length > 0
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
A `--midi` for a jam started again with an app newly picked for some parts:
one that is off, or leaves those parts out, gives way to the pick.
*/
export const midiForPicks = (
  midi: string | undefined,
  picks: readonly MidiPick[]
): string | undefined => {
  if (midi === undefined || picks.length === 0) {
    return midi
  }

  const { device, only } = readMidi(midi)
  if (device === MIDI_OFF) {
    return undefined
  }

  return only === undefined ||
    picks.every((pick) => PICKS[pick].parts.some((part) => only.includes(part)))
    ? midi
    : device
}

/**
The app to tell that it's played first, or nothing when the apps would settle
on it themselves: they go by the same order as `KEYS_ORDER`, and the first of
two before the second.
*/
export const firstToPlay = ({ turns }: MidiPlan): App | undefined => {
  const [first] = turns
  const place = (app: App): number =>
    KEYS_ORDER.indexOf(firstOf(app).name) * (MOST_COPIES + 1) + app.copy
  const usual = turns.toSorted((a, b) => place(a) - place(b))[0]
  return first === usual ? undefined : first
}

/**
What an app's help says of `--midi`. It can take turns at a controller when the
option's own lines show `active`, as in `auto:active`, and at its knobs too
when they show `active-knobs`. It takes parts of a controller when the
option's own lines show one, as `auto:pads` does: an app on an older
tSoundKit would take that for a device's name and hear nothing, so only the
app's word will do. The option's lines are the one that starts with it and
those under it that are set further in.
*/
export const readMidiHelp = (help: string): Exclude<MidiSupport, undefined> => {
  const indent = (line: string): number => line.search(/\S/v)
  const lines = help.split('\n')
  const at = lines.findIndex((line) => /^\s*--midi(?![\w\-])/v.test(line))
  if (at === -1) {
    return 'none'
  }

  const after = lines.slice(at + 1)
  const end = after.findIndex((line) => indent(line) <= indent(lines[at]!))
  const entry = [lines[at]!, ...(end === -1 ? after : after.slice(0, end))]
  const text = entry.join('\n')
  if (/[+:]active-knobs(?![\w\-])/v.test(text)) {
    return 'mixer'
  }

  if (/[+:]active(?![\w\-])/v.test(text)) {
    return 'active'
  }

  return /:(?:keys|pads|knobs|faders|buttons)(?![\w\-])/v.test(text)
    ? 'parts'
    : 'devices'
}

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
      resolve(code === 0 ? readMidiHelp(help) : undefined)
    })
  })
