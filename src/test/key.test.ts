import fs from 'node:fs'
import path from 'node:path'
import test from 'ava'
import { appCommands, shellLine } from '../commands.js'
import { jamKey, keyCommand, keyLine } from '../key.js'
import { readLineup } from '../lineup.js'
import { startJam } from '../jam.js'
import { fakeDeps, fakeTmux, temporaryFolder } from './fakes.js'

test('keeps a key, changes the running jam, and turns it off', async (t) => {
  const file = path.join(temporaryFolder(), 'tmusic', 'settings.json')
  const asked: string[] = []
  const change = async (key: string) => {
    asked.push(key)
    return key
  }

  const none = await keyCommand([], { file, change })
  t.true(none.text.startsWith('No key'))
  const set = await keyCommand(['D', 'amara'], { file, change })
  t.is(
    set.text,
    'D celtic (D E F G A C). Harmonicas with every note: C, F\nFor this jam and the next'
  )
  t.is(jamKey(undefined, file), 'D celtic')
  const wrong = await keyCommand(['nonsense'], { file, change })
  t.is(wrong.status, 2)
  t.is(jamKey(undefined, file), 'D celtic')
  await keyCommand(['off'], { file, change })
  t.is(jamKey(undefined, file), undefined)
  t.deepEqual(asked, ['D celtic', ''])
  const alone = await keyCommand(['Am'], {
    file,
    change: async () => undefined,
  })
  t.true(alone.text.endsWith('For jams started from now on'))
  fs.writeFileSync(file, 'broken')
  const broken = await keyCommand(['Am'], { file, change })
  t.is(broken.status, 1)
})

test('every app gets the key, quoted so the shell still sets it', (t) => {
  const read = readLineup(['band'])
  t.true(read.ok)
  if (!read.ok) {
    return
  }

  const commands = appCommands(read.lineup, {
    which: () => undefined,
    key: 'F# minor',
  })
  for (const { argv } of commands) {
    t.true(shellLine(argv).startsWith("TSOUNDKIT_KEY='F# minor' npx "))
  }
})

test('a jam takes the kept key, --key over it, and off for none', async (t) => {
  const run = async (key?: string) => {
    const { deps, out, errors } = fakeDeps({
      tmux: fakeTmux({ installed: false }),
    })
    const status = await startJam(
      { words: ['band'], passThrough: [], ...(key !== undefined && { key }) },
      { ...deps, keptKey: 'D celtic' }
    )
    return { status, text: [...out, ...errors].join('\n') }
  }

  const kept = await run()
  t.true(kept.text.includes("TSOUNDKIT_KEY='D celtic'"))
  const harp = await run('C harp')
  t.true(harp.text.includes("TSOUNDKIT_KEY='C major'"))
  const off = await run('off')
  t.false(off.text.includes('TSOUNDKIT_KEY'))
  const wrong = await run('nonsense')
  t.is(wrong.status, 2)
  t.is(keyLine('A blues'), 'A blues (A C D D# E G)')
})
