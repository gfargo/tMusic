import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { createInterface } from 'node:readline/promises'
import { fileURLToPath } from 'node:url'
import { settingsPath } from '@gfargo/tsoundkit/settings'
import {
  hushReminders,
  installedPackage,
  isNewer,
  knownVersions,
  latestVersions,
  updateCommand,
  updatesAreOn,
  type Installed,
} from '@gfargo/tsoundkit/updates'
import { APPS } from './apps.js'
import { readSettings, writeSetting } from './shared-settings.js'

/**
The commands tmusic keeps up to date: every app, and itself.
*/
const COMMANDS: ReadonlyArray<{ bin: string; title: string }> = [
  ...APPS.map(({ bin, title }) => ({ bin, title })),
  { bin: 'tmusic', title: 'tmusic' },
]

export type Copy = Installed & { readonly title: string }

/**
Every copy of the apps on PATH, not only the ones that run: with a few
versions of Node, each can have its own.
*/
export const installedCopies = (
  environment: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform
): Copy[] => {
  const folders = (environment['PATH'] ?? '')
    .split(path.delimiter)
    .filter((folder) => folder !== '')
  const copies: Copy[] = []
  for (const { bin, title } of COMMANDS) {
    for (const folder of folders) {
      // On Windows the command is a script beside the packages.
      const file =
        platform === 'win32'
          ? path.join(folder, 'node_modules', '@gfargo', bin, 'package.json')
          : path.join(folder, bin)
      const found = installedPackage(file)
      if (
        found?.by !== undefined &&
        found.name === `@gfargo/${bin}` &&
        copies.every(({ folder: other }) => other !== found.folder)
      ) {
        copies.push({ ...found, title })
      }
    }
  }

  return copies
}

/**
The copies a jam runs: the first of each on PATH. Another version of Node can
have older ones, which only `tmusic update` speaks of.
*/
export const copiesThatRun = (copies: readonly Copy[]): Copy[] =>
  copies.filter(
    ({ name }, index) =>
      copies.findIndex((other) => other.name === name) === index
  )

export type Outdated = Copy & { readonly live: string }

export const outdatedOf = (
  copies: readonly Copy[],
  live: Readonly<Record<string, string>>
): Outdated[] =>
  copies.flatMap((copy) => {
    const latest = live[copy.name]
    return latest !== undefined && isNewer(latest, copy.version)
      ? [{ ...copy, live: latest }]
      : []
  })

const namesOf = (copies: readonly Copy[]): string[] => [
  ...new Set(copies.map(({ name }) => name)),
]

/**
The one line that speaks for every app after a jam, or nothing when they are
all up to date.
*/
export const updatesLine = (
  outdated: readonly Outdated[]
): string | undefined => {
  if (outdated.length === 0) {
    return undefined
  }

  const parts = new Set(
    outdated.map(
      ({ title, live, version }) => `${title} ${live} (you have ${version})`
    )
  )
  return `Updates: ${[...parts].join(', ')}. Run tmusic update`
}

/**
As a jam starts: ask npm beside it for what's due, and keep the apps from
each saying it. Returns what to do once the jam is over or left: say it in
one line.
*/
export const watchUpdates = (
  print: (text: string) => void,
  environment: NodeJS.ProcessEnv = process.env
): (() => void) => {
  if (!updatesAreOn(environment)) {
    return () => undefined
  }

  const copies = copiesThatRun(installedCopies(environment))
  const names = namesOf(copies)
  if (names.length === 0) {
    return () => undefined
  }

  hushReminders(names, environment)
  const helper = fileURLToPath(new URL('refresh.js', import.meta.url))
  const child = spawn(process.execPath, [helper, ...names], {
    detached: true,
    stdio: 'ignore',
    env: environment,
    windowsHide: true,
  })
  child.on('error', () => {
    // It's asked again next time.
  })
  child.unref()
  return () => {
    const line = updatesLine(
      outdatedOf(copies, knownVersions(names, environment))
    )
    if (line !== undefined) {
      print(line)
    }
  }
}

export type UpdateDeps = {
  readonly out: (text: string) => void
  readonly error: (text: string) => void
  readonly copies: () => Copy[]
  readonly latest: (names: readonly string[]) => Promise<Record<string, string>>
  /**
  A jam is running in tmux.
  */
  readonly jamRuns: () => boolean
  /**
  Ask yes or no, or nothing when there's no one to ask.
  */
  readonly ask?: (question: string) => Promise<boolean>
  /**
  Run npm for a copy's own version of Node.
  */
  readonly install: (prefix: string, packages: readonly string[]) => number
  readonly settingsFile: string
}

export const systemUpdateDeps = (
  jamRuns: () => boolean,
  environment: NodeJS.ProcessEnv = process.env
): UpdateDeps => ({
  out(text) {
    console.log(text)
  },
  error(text) {
    console.error(text)
  },
  copies: () => installedCopies(environment),
  latest: async (names) => latestVersions(names, { environment, fresh: true }),
  jamRuns,
  ...(process.stdin.isTTY &&
    process.stdout.isTTY && {
      async ask(question) {
        const lines = createInterface({
          input: process.stdin,
          output: process.stdout,
        })
        try {
          const answer = await lines.question(question)
          return /^y(?:es)?$/iv.test(answer.trim())
        } catch {
          // Ctrl+C or Ctrl+D.
          return false
        } finally {
          lines.close()
        }
      },
    }),
  install(prefix, packages) {
    // Its own Node comes first, so the npm there, and any script a package
    // runs, use that version.
    const bin = process.platform === 'win32' ? prefix : path.join(prefix, 'bin')
    const own = path.join(bin, 'npm')
    return (
      spawnSync(
        fs.existsSync(own) ? own : 'npm',
        [
          'install',
          '--global',
          '--prefix',
          // Windows runs npm through a shell, which would split it at a space.
          process.platform === 'win32' ? `"${prefix}"` : prefix,
          ...packages,
        ],
        {
          stdio: 'inherit',
          shell: process.platform === 'win32',
          env: {
            ...environment,
            // eslint-disable-next-line @typescript-eslint/naming-convention -- its name
            PATH: [bin, environment['PATH'] ?? ''].join(path.delimiter),
          },
        }
      ).status ?? 1
    )
  },
  settingsFile: settingsPath('tsoundkit', { environment }),
})

/**
`tmusic update on|off`: whether to look for newer versions at all.
*/
const setUpdates = (
  word: 'on' | 'off',
  { out, error, settingsFile }: UpdateDeps
): 0 | 1 => {
  try {
    writeSetting(settingsFile, 'updates', word === 'on')
  } catch (error_) {
    error(`Couldn’t use ${settingsFile}: ${(error_ as Error).message}`)
    return 1
  }

  out(
    word === 'on'
      ? 'tmusic and the apps look for newer versions once a day, and say so'
      : 'tmusic and the apps no longer look for newer versions. tmusic update still does'
  )
  return 0
}

const isOff = (file: string): boolean => {
  try {
    return readSettings(file)['updates'] === false
  } catch {
    return false
  }
}

/**
Update every copy that's behind, each with the npm of the Node it's in, once
they say yes. Returns the exit status.
*/
export const updateCommandLine = async (
  words: readonly string[],
  { yes = false }: { readonly yes?: boolean },
  deps: UpdateDeps
): Promise<0 | 1 | 2> => {
  const [word] = words
  if (
    words.length > 1 ||
    (word !== undefined && word !== 'on' && word !== 'off')
  ) {
    deps.error('tmusic update takes nothing after it, or on or off')
    return 2
  }

  if (word !== undefined) {
    return setUpdates(word, deps)
  }

  const copies = deps.copies()
  if (copies.length === 0) {
    deps.out(
      'None of the apps is installed for the whole computer, so there is nothing to update: npx fetches the latest version of each'
    )
    return 0
  }

  const names = namesOf(copies)
  const live = await deps.latest(names)
  if (Object.keys(live).length === 0) {
    deps.error('Couldn’t reach npm, so there’s no telling what is out of date')
    return 1
  }

  const outdated = outdatedOf(copies, live)
  const reminders = isOff(deps.settingsFile)
    ? '\nReminders are off: tmusic update on turns them on'
    : ''
  if (outdated.length === 0) {
    deps.out(`Everything is up to date${reminders}`)
    return 0
  }

  deps.out(['Out of date:', ...linesOf(outdated)].join('\n') + reminders)
  // The others belong to a tool tmusic doesn't run.
  const byHand = outdated.filter(({ prefix }) => prefix === undefined)
  if (byHand.length > 0) {
    deps.out(
      [
        '',
        'To update these:',
        ...byHand.map((copy) => `  ${updateCommand(copy)}`),
      ].join('\n')
    )
  }

  if (byHand.length === outdated.length) {
    return 0
  }

  if (deps.jamRuns()) {
    deps.error(
      '\nA jam is running, and updating would change the apps under it. Run tmusic stop first'
    )
    return 1
  }

  if (!yes) {
    if (deps.ask === undefined) {
      deps.out('\nRun tmusic update --yes to update them')
      return 0
    }

    if (!(await deps.ask('\nUpdate them now? (y/N) '))) {
      deps.out('Nothing was changed')
      return 0
    }
  }

  return installAll(outdated, deps)
}

const linesOf = (outdated: readonly Outdated[]): string[] => {
  const width = Math.max(...outdated.map(({ title }) => title.length))
  const places = new Set(outdated.map(({ prefix }) => prefix))
  return outdated.map(({ title, version, live, prefix }) => {
    const place =
      prefix === undefined || places.size === 1 ? '' : `  in ${prefix}`
    return `  ${title.padEnd(width)}  ${version} → ${live}${place}`
  })
}

const installAll = (outdated: readonly Outdated[], deps: UpdateDeps): 0 | 1 => {
  const byPrefix = new Map<string, string[]>()
  for (const { prefix, name, live } of outdated) {
    if (prefix !== undefined) {
      byPrefix.set(prefix, [...(byPrefix.get(prefix) ?? []), `${name}@${live}`])
    }
  }

  const failed: string[] = []
  for (const [prefix, packages] of byPrefix) {
    deps.out(`\nUpdating ${packages.join(', ')}`)
    if (deps.install(prefix, packages) !== 0) {
      failed.push(prefix)
    }
  }

  // What's there now, rather than what npm said.
  const now = new Map(deps.copies().map((copy) => [copy.folder, copy.version]))
  const behind = outdated.filter(
    ({ prefix, folder, live }) =>
      prefix !== undefined && isNewer(live, now.get(folder) ?? '0.0.0')
  )
  if (failed.length > 0 || behind.length > 0) {
    deps.error(
      [
        '',
        'Not updated:',
        ...linesOf(behind.length > 0 ? behind : outdated),
      ].join('\n')
    )
    return 1
  }

  deps.out('\nEverything is up to date')
  return 0
}
