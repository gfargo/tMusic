import fs from 'node:fs'
import path from 'node:path'
import test from 'ava'
import { findApp } from '../apps.js'
import { findInstalled, olderLines } from '../older.js'
import { temporaryFolder } from './fakes.js'

const apps = (...names: string[]) => names.map((name) => findApp(name)!)

const onKit =
  (kits: Record<string, string>) =>
  ({ bin, title }: { bin: string; title: string }) =>
    kits[bin] === undefined
      ? undefined
      : { title, version: '0.1.0', kit: kits[bin] }

test('says what an older app leaves out of this jam', (t) => {
  const lineup = apps('drums', 'piano', 'guide', 'fx')
  t.deepEqual(
    olderLines(
      lineup,
      onKit({ tdrums: '0.43.0', tpiano: '0.41.1', tguide: '0.47.0' })
    ),
    [
      'tDrums 0.1.0 is too old to share levels with tFx. Run tmusic update',
      "tPiano 0.1.0 is too old to follow the jam's key or play with tGuide or share levels with tFx. Run tmusic update",
    ]
  )
})

test('says nothing of apps new enough, or not installed', (t) => {
  const lineup = apps('drums', 'piano', 'fx')
  t.deepEqual(
    olderLines(lineup, onKit({ tdrums: '0.47.0', tpiano: '0.48.0' })),
    []
  )
  // Without tFx there are no levels to share.
  t.deepEqual(olderLines(apps('drums'), onKit({ tdrums: '0.40.0' })), [])
})

test('speaks once for two of an app', (t) => {
  const piano = findApp('piano')!
  const twice = [piano, { ...piano, name: 'piano-2', copy: 2 }]
  t.deepEqual(olderLines(twice, onKit({ tpiano: '0.44.0' })), [
    'tPiano 0.1.0 is too old to play beside another of itself. Run tmusic update',
  ])
})

test('finds the tSoundKit of an installed app, inside it or beside it', (t) => {
  const root = fs.realpathSync(temporaryFolder())
  const put = (folder: string, name: string, version: string) => {
    fs.mkdirSync(path.join(root, folder), { recursive: true })
    fs.writeFileSync(
      path.join(root, folder, 'package.json'),
      JSON.stringify({ name: `@gfargo/${name}`, version })
    )
  }

  put('a/@gfargo/tpiano', 'tpiano', '0.43.0')
  put('a/@gfargo/tpiano/node_modules/@gfargo/tsoundkit', 'tsoundkit', '0.48.0')
  put('b/@gfargo/tpiano', 'tpiano', '0.37.0')
  put('b/@gfargo/tsoundkit', 'tsoundkit', '0.40.0')
  put('c/@gfargo/tpiano', 'tpiano', '0.1.0')
  const find = (folder: string) => {
    const file = path.join(root, folder, '@gfargo/tpiano/bin.js')
    fs.writeFileSync(file, '')
    return findInstalled(findApp('piano')!, () => file)
  }

  t.deepEqual(find('a'), { title: 'tPiano', version: '0.43.0', kit: '0.48.0' })
  t.is(find('b')?.kit, '0.40.0')
  t.is(find('c'), undefined)
  t.is(
    findInstalled(findApp('piano')!, () => undefined),
    undefined
  )
})
