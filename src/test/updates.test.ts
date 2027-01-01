import fs from 'node:fs'
import path from 'node:path'
import test from 'ava'
import {
  copiesThatRun,
  installedCopies,
  outdatedOf,
  updateCommandLine,
  updatesLine,
  type Copy,
  type UpdateDeps,
} from '../updates.js'
import { temporaryFolder } from './fakes.js'

const copy = (
  bin: string,
  title: string,
  version: string,
  prefix: string | undefined = '/node'
): Copy => ({
  name: `@gfargo/${bin}`,
  title,
  version,
  folder: `${prefix ?? '/pnpm'}/lib/node_modules/@gfargo/${bin}`,
  by: prefix === undefined ? 'pnpm' : 'npm',
  ...(prefix !== undefined && { prefix }),
})

const BEHIND = [
  copy('tdrums', 'tDrums', '0.31.0'),
  copy('tbass', 'tBass', '0.19.0'),
  copy('tbass', 'tBass', '0.18.0', '/other node'),
]

const LIVE: Record<string, string> = {
  '@gfargo/tdrums': '0.31.0',
  '@gfargo/tbass': '0.19.1',
}

const faked = ({
  copies = BEHIND,
  live = LIVE,
  answer = undefined as boolean | undefined,
  jam = false,
  status = 0,
} = {}) => {
  const out: string[] = []
  const errors: string[] = []
  const installed: Array<[string, readonly string[]]> = []
  let now = copies
  const deps: UpdateDeps = {
    out(text) {
      out.push(text)
    },
    error(text) {
      errors.push(text)
    },
    copies: () => now,
    latest: async () => live,
    jamRuns: () => jam,
    ...(answer !== undefined && { ask: async () => answer }),
    install(prefix, packages) {
      installed.push([prefix, packages])
      if (status === 0) {
        now = now.map((each) =>
          each.prefix === prefix
            ? { ...each, version: live[each.name] ?? each.version }
            : each
        )
      }

      return status
    },
    settingsFile: path.join(temporaryFolder(), 'tsoundkit', 'settings.json'),
  }
  return { deps, out, errors, installed }
}

test('finds every copy on PATH, and leaves out ones run from source', (t) => {
  const root = fs.realpathSync(temporaryFolder())
  const add = (prefix: string, bin: string, modules = 'lib/node_modules') => {
    const folder = path.join(root, prefix, modules, '@gfargo', bin)
    fs.mkdirSync(path.join(folder, 'dist'), { recursive: true })
    fs.writeFileSync(path.join(folder, 'dist/bin.js'), '')
    fs.writeFileSync(
      path.join(folder, 'package.json'),
      JSON.stringify({ name: `@gfargo/${bin}`, version: '1.0.0' })
    )
    const bins = path.join(root, prefix, 'bin')
    fs.mkdirSync(bins, { recursive: true })
    fs.symlinkSync(path.join(folder, 'dist/bin.js'), path.join(bins, bin))
    return bins
  }

  const folders = [
    add('a', 'tbass'),
    add('b', 'tbass'),
    add('b', 'tmusic'),
    add('c', 'tpiano', 'project'),
  ]
  const found = installedCopies(
    { PATH: folders.join(path.delimiter) },
    'darwin'
  )
  t.deepEqual(
    found.map(({ title, prefix }) => [title, prefix]),
    [
      ['tBass', path.join(root, 'a')],
      ['tBass', path.join(root, 'b')],
      ['tmusic', path.join(root, 'b')],
    ]
  )
  // After a jam, only those it ran are spoken of.
  t.deepEqual(
    copiesThatRun(found).map(({ title, prefix }) => [title, prefix]),
    [
      ['tBass', path.join(root, 'a')],
      ['tmusic', path.join(root, 'b')],
    ]
  )
})

test('one line speaks for every app', (t) => {
  t.is(updatesLine([]), undefined)
  const outdated = outdatedOf(BEHIND.slice(0, 2), LIVE)
  t.is(
    updatesLine(outdated),
    'Updates: tBass 0.19.1 (you have 0.19.0). Run tmusic update'
  )
})

test('updates each copy where it is, once they say yes', async (t) => {
  const { deps, out, installed } = faked({ answer: true })
  t.is(await updateCommandLine([], {}, deps), 0)
  t.deepEqual(installed, [
    ['/node', ['@gfargo/tbass@0.19.1']],
    ['/other node', ['@gfargo/tbass@0.19.1']],
  ])
  t.regex(out[0]!, /tBass {2}0\.18\.0 → 0\.19\.1 {2}in \/other node/v)
  t.notRegex(out[0]!, /tDrums/v)
  t.regex(out.at(-1)!, /Everything is up to date/v)
})

test('changes nothing on a no, with no one to ask, or under a jam', async (t) => {
  for (const options of [{ answer: false }, {}, { answer: true, jam: true }]) {
    const { deps, installed } = faked(options)
    // eslint-disable-next-line no-await-in-loop -- one at a time
    const status = await updateCommandLine([], {}, deps)
    t.is(status, options.jam === true ? 1 : 0)
    t.deepEqual(installed, [])
  }

  const { deps, installed } = faked()
  t.is(await updateCommandLine([], { yes: true }, deps), 0)
  t.is(installed.length, 2)
})

test('says what is up to date, out of reach, and what npm did not update', async (t) => {
  const current = faked({ copies: BEHIND.slice(0, 1) })
  t.is(await updateCommandLine([], {}, current.deps), 0)
  t.deepEqual(current.out, ['Everything is up to date'])
  const offline = faked({ live: {} })
  t.is(await updateCommandLine([], {}, offline.deps), 1)
  t.regex(offline.errors[0]!, /Couldn’t reach npm/v)
  const failing = faked({ answer: true, status: 1 })
  t.is(await updateCommandLine([], {}, failing.deps), 1)
  t.regex(failing.errors[0]!, /Not updated:\n {2}tBass/v)
})

test('a copy pnpm installed is left to pnpm', async (t) => {
  const { deps, out, installed } = faked({
    answer: true,
    copies: [
      {
        ...copy('tbass', 'tBass', '0.19.0'),
        by: 'pnpm',
        prefix: undefined,
      } as unknown as Copy,
    ],
  })
  t.is(await updateCommandLine([], {}, deps), 0)
  t.deepEqual(installed, [])
  t.regex(out.at(-1)!, /pnpm add --global @gfargo\/tbass@latest/v)
})

test('turns the reminders off and on, and keeps the other settings', async (t) => {
  const { deps, out } = faked({ copies: BEHIND.slice(0, 1) })
  fs.mkdirSync(path.dirname(deps.settingsFile), { recursive: true })
  fs.writeFileSync(deps.settingsFile, '{"midiLights": false}')
  t.is(await updateCommandLine(['off'], {}, deps), 0)
  t.deepEqual(JSON.parse(fs.readFileSync(deps.settingsFile, 'utf8')), {
    midiLights: false,
    updates: false,
  })
  await updateCommandLine([], {}, deps)
  t.regex(out.at(-1)!, /Reminders are off/v)
  t.is(await updateCommandLine(['on'], {}, deps), 0)
  t.is(await updateCommandLine(['now'], {}, deps), 2)
})
