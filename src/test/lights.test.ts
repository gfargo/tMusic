import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'ava'
import { lightsCommand } from '../lights.js'

test('turns the lights off and on, and keeps the other settings', (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'tmusic-lights-'))
  const file = path.join(folder, 'tsoundkit', 'settings.json')
  t.true(lightsCommand([], file).text.startsWith('On'))
  t.is(lightsCommand(['off'], file).status, 0)
  t.true(lightsCommand([], file).text.startsWith('Off'))
  fs.writeFileSync(file, '{"other": 1, "midiLights": false}')
  lightsCommand(['on'], file)
  t.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), {
    other: 1,
    midiLights: true,
  })
  fs.writeFileSync(file, 'broken')
  t.is(lightsCommand(['off'], file).status, 1)
  t.is(fs.readFileSync(file, 'utf8'), 'broken')
  t.is(lightsCommand(['dim'], file).status, 2)
  fs.rmSync(folder, { recursive: true })
})
