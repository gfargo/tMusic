import { APPS, appNamed, type App } from './apps.js'
import { takeMidi, takeTempo } from './args.js'
import { jamKey, keyLine, keyProblem } from './key.js'
import {
  appCommands,
  launchOf,
  paneScript,
  shellLine,
  type AppCommand,
  type Which,
} from './commands.js'
import { tempoProblem } from './flags.js'
import {
  planLayout,
  tooSmallText,
  type FxPlace,
  type Layout,
  type Size,
} from './layout.js'
import {
  jamWords,
  withFlags,
  readLastJam,
  writeLastJam,
  type LastJam,
} from './last.js'
import { appWord, jamApps, PRESETS, readLineup, type Lineup } from './lineup.js'
import {
  firstToPlay,
  MIDI_PICKS,
  midiForPicks,
  midiLines,
  midiProblem,
  planMidi,
  type AskMidi,
  type MidiPick,
  type MidiRequest,
  type MidiSupport,
} from './midi.js'
import {
  appNames,
  detectOpener,
  openCommands,
  plainText,
  sourceLines,
} from './plain.js'
import { olderLines, type FoundApp } from './older.js'
import { SESSION, TmuxError, type Tmux } from './tmux.js'

/**
What a jam is asked to be, from the command line or the last jam.
*/
export type JamRequest = {
  readonly words: readonly string[]
  readonly fx?: boolean
  readonly tmux?: boolean
  readonly open?: boolean
  readonly fxAt?: FxPlace
  /**
  Tmusic's own `--tempo`, which wins over one after `--`.
  */
  readonly tempo?: string
  /**
  Tmusic's own `--midi`: the devices the jam listens to, and maybe only some
  parts of them.
  */
  readonly midi?: string
  /**
  The apps that get the keys, the pads and the knobs.
  */
  readonly midiKeys?: string
  readonly midiPads?: string
  readonly midiKnobs?: string
  readonly key?: string
  readonly passThrough: readonly string[]
  readonly dryRun?: boolean
}

/**
Everything a jam reaches outside itself. The command line gives the real
ones; tests give their own.
*/
export type JamDeps = {
  readonly out: (text: string) => void
  readonly error: (text: string) => void
  readonly which: Which
  readonly tmux: Tmux
  /**
  Run inside tmux (TMUX is set): the jam opens in a new window there.
  */
  readonly inside: boolean
  /**
  The terminal's size, when it is one.
  */
  readonly terminalSize?: Size
  /**
  Standard input and output are a terminal, so `tmux attach` can show the
  jam here.
  */
  readonly interactive: boolean
  readonly lastFile: string
  readonly syncAddress: string
  /**
  The key `tmusic key` keeps jams in.
  */
  readonly keptKey?: string | undefined
  /**
  Get the shared beat ready, and say whether apps are already playing on
  it.
  */
  readonly prepareSync: () => Promise<'free' | 'playing'>
  /**
  What an app takes in `--midi`, from the app itself.
  */
  readonly askMidi: AskMidi
  /**
  The installed app a jam runs, when it is one. Without this, none is called
  too old.
  */
  readonly findInstalled?: (app: App) => FoundApp | undefined
  /**
  Something to say again once the jam is over or left, as tmux covers what was
  said before it.
  */
  readonly sayAfter?: (text: string) => void
  readonly platform: NodeJS.Platform
  /**
  Run a command to the end, for opening tabs.
  */
  readonly runCommand: (argv: readonly string[]) => number
  readonly environment: NodeJS.ProcessEnv
  readonly now?: () => Date
}

/**
Exit codes: 0 when it went, 1 when it couldn't start, 2 for a command line
it can't read.
*/
export type ExitCode = 0 | 1 | 2

const fxPlaceText = (layout: Layout): string => {
  const rows = layout.rows.length
  const tiled =
    rows === 1 ? 'side by side' : `in ${rows} rows (${layout.rows.join(' + ')})`
  switch (layout.fxAt) {
    case 'corner': {
      const [beside = 0, ...below] = layout.rows
      return `tFx at the top right with ${beside === 1 ? 'one app' : `${beside} apps`} beside it${below.length === 0 ? '' : `, the others below${below.length === 1 ? '' : ` in ${below.length} rows (${below.join(' + ')})`}`}`
    }

    case 'side': {
      return `tFx on the right, the others ${tiled}`
    }

    case 'top': {
      return `tFx along the top, the others ${tiled} below it`
    }

    case 'none': {
      return `the apps ${tiled}`
    }
  }
}

export const quitText = (made: 'session' | 'window'): string =>
  [
    'Ctrl+C in a pane quits that app, and the pane closes with it.',
    made === 'session'
      ? `To end the whole jam: tmusic stop, or tmux kill-session -t ${SESSION}, or the tmux prefix (Ctrl+B unless you moved it) then & in its window.`
      : "To end the whole jam: tmusic stop, or the tmux prefix (Ctrl+B unless you moved it) then & in the jam's window.",
    made === 'session'
      ? `Prefix then D leaves the jam playing, and tmux attach -t ${SESSION} comes back to it.`
      : 'Prefix then N or P moves between this window and your others.',
  ].join('\n')

const keep = (deps: JamDeps, jam: LastJam): void => {
  try {
    writeLastJam(deps.lastFile, jam)
  } catch (error) {
    deps.error(
      `Couldn't keep this jam for tmusic again: ${error instanceof Error ? error.message : String(error)}`
    )
  }
}

/**
A jam read from the command line and ready to start.
*/
type Jam = {
  readonly request: JamRequest
  readonly deps: JamDeps
  readonly lineup: Lineup
  readonly commands: readonly AppCommand[]
  readonly leader: AppCommand | undefined
  /**
  The app a MIDI controller plays first, when it plays them in turn.
  */
  readonly playedFirst: App | undefined
  /**
  The jam as `tmusic again` keeps it.
  */
  readonly kept: (running?: LastJam['running']) => LastJam
}

const announce = async ({ deps }: Jam): Promise<void> => {
  if ((await deps.prepareSync()) === 'playing') {
    deps.out('Apps are already playing with --sync: this jam joins them.')
  }
}

/**
Without tmux: print the commands to run, one per terminal.
*/
const printJam = (jam: Jam): ExitCode => {
  const { request, deps, commands } = jam
  const again = jamWords({ ...jam.kept(), tmux: true })
  const text = plainText(commands, {
    reason: request.tmux === false ? 'flag' : 'no-tmux',
    opener: detectOpener(deps.environment, deps.which),
    openWords: withFlags(again, ['--open']),
  })
  deps.out(`\n${text}`)
  if (request.dryRun !== true) {
    keep(deps, jam.kept())
  }

  return 0
}

/**
`--open`: a tab or window of its own for each app, the leader first.
*/
const openJam = async (jam: Jam): Promise<ExitCode> => {
  const { deps, commands, leader } = jam
  const opener = detectOpener(deps.environment, deps.which)
  if (opener === undefined) {
    deps.out('\n' + plainText(commands, { reason: 'flag' }))
    deps.error(
      "\nThis terminal can't open tabs from the command line, so start each one by hand. tmusic --open knows kitty, WezTerm, iTerm2 and macOS Terminal."
    )
    return 1
  }

  await announce(jam)
  for (const [index, argv] of openCommands(
    commands,
    opener,
    deps.syncAddress
  ).entries()) {
    if (deps.runCommand(argv) !== 0) {
      deps.error(
        `\n${opener.name} didn't open ${commands[index]!.app.title}. ${opener.hint}`
      )
      return 1
    }
  }

  keep(deps, jam.kept())
  deps.out(
    `\nOpened ${commands.length === 1 ? 'a tab' : `${commands.length} tabs`} in ${opener.name}, ${(leader ?? commands[0]!).app.title} first. Ctrl+C in each quits that app.`
  )
  return 0
}

const layoutLines = (
  commands: readonly AppCommand[],
  layout: Layout
): string[] =>
  commands.map((command, index) => {
    const box = layout.boxes[index]!
    return `  ${command.app.title.padEnd(9)} ${String(box.width).padStart(3)}×${String(box.height).padEnd(3)} at ${box.x},${box.y}`
  })

/**
The size the jam's window will have: the window tmusic runs in, inside
tmux, or this terminal less tmux's status line.
*/
const expectedSize = (deps: JamDeps): Size => {
  const terminal = deps.terminalSize ?? { columns: 160, rows: 48 }
  if (deps.inside) {
    return deps.tmux.currentWindowSize() ?? terminal
  }

  return {
    columns: terminal.columns,
    rows: terminal.rows - deps.tmux.statusRows(),
  }
}

/**
In tmux: a pane each, laid out so every app has room.
*/
const tmuxJam = async (jam: Jam): Promise<ExitCode> => {
  const { request, deps, lineup, commands, leader } = jam
  if (!deps.inside && deps.tmux.hasSession(SESSION)) {
    deps.error(
      `\nA jam is already running in the tmux session ${SESSION}: tmux attach -t ${SESSION} shows it, and tmusic stop ends it.`
    )
    return 1
  }

  const fx = lineup.fx ? appNamed('fx') : undefined
  const plan = (size: Size) =>
    planLayout(size, lineup.apps, fx, request.fxAt ?? 'auto')
  const tooSmall = (size: Size) => {
    const result = plan(size)
    deps.error(
      '\n' +
        tooSmallText(result.ok ? size : result.needed, size, {
          appCount: lineup.apps.length,
          fx: fx !== undefined,
        })
    )
    return 1 as const
  }

  const expected = expectedSize(deps)
  const planned = plan(expected)
  if (!planned.ok) {
    return tooSmall(expected)
  }

  if (request.dryRun === true) {
    deps.out(
      `\nWould open ${deps.inside ? 'a new tmux window' : `the tmux session ${SESSION}`} (${expected.columns}×${expected.rows}): ${fxPlaceText(planned.layout)}.\n` +
        layoutLines(commands, planned.layout).join('\n')
    )
    return 0
  }

  await announce(jam)
  const panes = commands.map((command) => ({
    title: command.app.title,
    command: [
      'sh',
      '-c',
      paneScript(command, {
        syncAddress: deps.syncAddress,
        leaderTitle: leader?.app.title,
      }),
    ],
  }))
  let layout: Layout | undefined
  let started
  try {
    started = deps.tmux.start(panes, {
      inside: deps.inside,
      size: expected,
      // The computer's keys play the app the controller does.
      front: Math.max(
        0,
        commands.findIndex(({ app }) => app === jam.playedFirst)
      ),
      layoutFor(size) {
        const fitted = plan(size)
        layout = fitted.ok ? fitted.layout : undefined
        return layout
      },
    })
  } catch (error) {
    if (error instanceof TmuxError) {
      deps.error(`\n${error.message}`)
      return 1
    }

    throw error
  }

  if ('tooSmall' in started) {
    return tooSmall(started.tooSmall)
  }

  const { session, windowId, made } = started
  keep(deps, jam.kept({ session, windowId, made }))
  const where =
    made === 'session'
      ? `Started the tmux session ${SESSION}`
      : `Opened a window in the tmux session ${session}`
  const waits =
    leader === undefined
      ? ''
      : ` The others wait for ${leader.app.title} to start the beat.`
  deps.out(
    `\n${where}: ${layout === undefined ? 'one pane each' : fxPlaceText(layout)}.${waits}\n${quitText(made)}`
  )
  if (made === 'session') {
    if (deps.interactive) {
      deps.tmux.attach(SESSION)
    } else {
      deps.out(
        `\nThis isn't a terminal, so see it with tmux attach -t ${SESSION}.`
      )
    }
  }

  return 0
}

/**
Ask every app in the jam what it takes in `--midi`, all at once.
*/
const midiSupport = async (
  lineup: Lineup,
  deps: JamDeps
): Promise<Map<App, MidiSupport>> => {
  const launches = jamApps(lineup).map((app) => ({
    app,
    ...launchOf(app, deps.which),
  }))
  const fetched = launches.filter(({ source }) => source === 'npx')
  if (fetched.length > 0) {
    deps.out(
      `Asking npx for ${appNames(fetched)}, to see what ${fetched.length === 1 ? 'it takes' : 'they take'}...`
    )
  }

  return new Map(
    await Promise.all(
      launches.map(
        async ({ app, run, source }) =>
          [app, await deps.askMidi(run, source)] as const
      )
    )
  )
}

/**
The apps picked for parts of a controller, without the ones not picked.
*/
const midiPicks = (
  from: Readonly<Partial<Record<MidiPick, string>>>
): Partial<Record<MidiPick, string>> =>
  Object.fromEntries(
    MIDI_PICKS.filter((pick) => from[pick] !== undefined).map((pick) => [
      pick,
      from[pick],
    ])
  )

/**
Start a jam: in tmux when it's there, otherwise by printing (or, with
`--open`, opening) one command per terminal.
*/
export const startJam = async (
  request: JamRequest,
  deps: JamDeps
): Promise<ExitCode> => {
  const read = readLineup(request.words, { fx: request.fx !== false })
  if (!read.ok) {
    deps.error(read.problem)
    return 2
  }

  const { lineup, notes } = read
  const fromDashes = takeTempo(request.passThrough)
  const tempo = request.tempo ?? fromDashes.tempo
  const problem = tempo === undefined ? undefined : tempoProblem(tempo)
  if (problem !== undefined) {
    deps.error(problem)
    return 2
  }

  const wrongKey =
    request.key === undefined ? undefined : keyProblem(request.key)
  if (wrongKey !== undefined) {
    deps.error(wrongKey)
    return 2
  }

  const key = request.key === undefined ? deps.keptKey : jamKey(request.key)
  const { midi: everyApp, rest: passThrough } = takeMidi(fromDashes.rest)
  const midi: MidiRequest = {
    midi: request.midi,
    ...midiPicks(request),
    everyApp,
  }
  const wrongMidi = midiProblem(lineup, midi)
  if (wrongMidi !== undefined) {
    deps.error(wrongMidi)
    return 2
  }

  const support = await midiSupport(lineup, deps)
  const midiPlan = planMidi(lineup, midi, support, deps.platform)
  const commands = appCommands(lineup, {
    passThrough,
    tempo,
    midiFor: midiPlan.valueFor,
    playsFirst: firstToPlay(midiPlan),
    mixer: midiPlan.mixer,
    turns: midiPlan.turns,
    key,
    which: deps.which,
  })
  const leader = commands.find((command) => command.leads)
  const older = olderLines(
    commands.map(({ app }) => app),
    (app) => deps.findInstalled?.(app)
  )
  for (const line of older) {
    deps.sayAfter?.(line)
  }

  deps.out(
    [
      `tmusic: ${appNames(commands)}${leader === undefined ? '' : ', on one beat'}`,
      ...sourceLines(commands, tempo),
      ...midiLines(lineup, midiPlan, midi, support),
      ...(key === undefined ? [] : [`  Key: ${keyLine(key)}`]),
      ...notes.map((note) => `  (${note})`),
      ...older.map((line) => `  (${line})`),
      ...(tempo !== undefined && leader === undefined
        ? [`  (no app here takes a tempo, so ${tempo} BPM goes unused)`]
        : []),
    ].join('\n')
  )
  const startedAt = (deps.now ?? (() => new Date()))().toISOString()
  const jam: Jam = {
    request,
    deps,
    lineup,
    commands,
    leader,
    playedFirst: midiPlan.turns[0],
    kept: (running) => ({
      version: 1,
      apps: lineup.apps.map((app) => app.name),
      fx: lineup.fx,
      fxAt: request.fxAt ?? 'auto',
      ...(tempo !== undefined && { tempo }),
      ...(request.midi !== undefined && { midi: request.midi }),
      ...midiPicks(request),
      ...(request.key !== undefined && { key: request.key }),
      passThrough: fromDashes.rest,
      tmux: request.tmux !== false,
      open: request.open === true,
      ...(running !== undefined && { running }),
      startedAt,
    }),
  }
  if (request.open === true && request.dryRun !== true) {
    return openJam(jam)
  }

  if (
    request.tmux === false ||
    request.open === true ||
    !deps.tmux.available()
  ) {
    return printJam(jam)
  }

  return tmuxJam(jam)
}

/**
MIDI for `tmusic again`: what's typed now wins over what was kept, wherever
each was typed, so the two never meet as a contradiction.
*/
const midiAgain = (
  typed: Omit<JamRequest, 'words'>,
  jam: LastJam
): Pick<JamRequest, 'midi' | MidiPick | 'passThrough'> => {
  const passThrough =
    typed.passThrough.length > 0 ? typed.passThrough : jam.passThrough
  const typedPicks = midiPicks(typed)
  const typedHere =
    typed.midi !== undefined || Object.keys(typedPicks).length > 0
  if (takeMidi(typed.passThrough).midi !== undefined) {
    return {
      ...(typed.midi !== undefined && { midi: typed.midi }),
      ...typedPicks,
      passThrough,
    }
  }

  // Picking an app turns MIDI back on after a jam without it, or without the
  // parts it's picked for.
  const midi =
    typed.midi ??
    midiForPicks(
      jam.midi,
      MIDI_PICKS.filter((pick) => typed[pick] !== undefined)
    )
  return {
    ...(midi !== undefined && { midi }),
    ...midiPicks(jam),
    ...typedPicks,
    passThrough: typedHere ? takeMidi(passThrough).rest : passThrough,
  }
}

/**
`tmusic again`: the last jam, with any flag typed now in place of the one
kept.
*/
export const againJam = async (
  typed: Omit<JamRequest, 'words'> & { readonly words: readonly string[] },
  deps: JamDeps
): Promise<ExitCode> => {
  if (typed.words.length > 0) {
    deps.error(
      `tmusic again starts the last jam as it was, so it takes no app names (${typed.words.join(' ')}). To start another, name it: tmusic ${typed.words.join(' ')}`
    )
    return 2
  }

  const read = readLastJam(deps.lastFile)
  if (!read.ok) {
    deps.error(
      read.problem === 'none'
        ? 'There is no last jam yet. Start one, such as tmusic band, and tmusic again starts it again.'
        : `The last jam in ${deps.lastFile} can't be read. Start one by name, such as tmusic band, and it's kept again.`
    )
    return 1
  }

  const { jam } = read
  const key = typed.key ?? jam.key
  const request: JamRequest = {
    ...(key !== undefined && { key }),
    words: jam.apps.map((name) => appWord(name)),
    fx: typed.fx ?? jam.fx,
    tmux: typed.tmux ?? jam.tmux,
    open: typed.open ?? jam.open,
    fxAt: typed.fxAt ?? jam.fxAt,
    ...(typed.tempo === undefined
      ? jam.tempo === undefined
        ? {}
        : { tempo: jam.tempo }
      : { tempo: typed.tempo }),
    ...midiAgain(typed, jam),
    dryRun: typed.dryRun,
  }
  const words = jamWords({
    version: jam.version,
    apps: jam.apps,
    open: jam.open,
    startedAt: jam.startedAt,
    fx: request.fx ?? jam.fx,
    fxAt: request.fxAt ?? jam.fxAt,
    tmux: request.tmux ?? jam.tmux,
    passThrough: request.passThrough,
    ...(request.tempo !== undefined && { tempo: request.tempo }),
    ...(request.midi !== undefined && { midi: request.midi }),
    ...midiPicks(request),
    ...(key !== undefined && { key }),
  })
  deps.out(`Again: tmusic ${shellLine(words)}${request.open ? ' --open' : ''}`)
  return startJam(request, deps)
}

/**
`tmusic stop`: end the jam tmux is running.
*/
export const stopJam = (deps: JamDeps): ExitCode => {
  const read = readLastJam(deps.lastFile)
  const running = read.ok ? read.jam.running : undefined
  if (running !== undefined && deps.tmux.stop(running)) {
    deps.out(
      running.made === 'session'
        ? `Stopped the jam: ended the tmux session ${running.session}.`
        : `Stopped the jam: closed its window in the tmux session ${running.session}.`
    )
    if (read.ok) {
      const { running: _, ...rest } = read.jam
      keep(deps, rest)
    }

    return 0
  }

  if (
    deps.tmux.hasSession(SESSION) &&
    deps.tmux.stop({ session: SESSION, windowId: '', made: 'session' })
  ) {
    deps.out(`Stopped the jam: ended the tmux session ${SESSION}.`)
    return 0
  }

  deps.out(
    read.ok && !read.jam.tmux
      ? 'The last jam ran in terminals of its own, not tmux: Ctrl+C in each one quits that app.'
      : 'No jam is running in tmux.'
  )
  return 0
}

/**
`tmusic list`: the presets and the apps.
*/
export const listText = (): string => {
  const presetWidth = Math.max(...PRESETS.map((preset) => preset.name.length))
  const appsWidth = Math.max(
    ...PRESETS.map((preset) => preset.apps.join(' ').length)
  )
  const nameWidth = Math.max(...APPS.map((app) => app.name.length))
  const titleWidth = Math.max(...APPS.map((app) => app.title.length))
  return [
    'Presets (tFx joins each one unless --no-fx)',
    ...PRESETS.map(
      (preset) =>
        `  ${preset.name.padEnd(presetWidth)}  ${preset.apps.join(' ').padEnd(appsWidth)}  ${preset.about}`
    ),
    '',
    'Apps (by name, or by command, such as tdrums)',
    ...APPS.map(
      (app) =>
        `  ${app.name.padEnd(nameWidth)}  ${app.title.padEnd(titleWidth)}  ${`${app.minColumns}×${app.minRows}`.padEnd(5)}  ${app.about}`
    ),
    '',
    'The size is the smallest pane each app draws in. Mix presets and apps:',
    'tmusic beats bass. The first app that keeps time leads the beat.',
  ].join('\n')
}
