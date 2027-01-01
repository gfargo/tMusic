#!/usr/bin/env node
/*
Takes the readme's pictures of a jam: `yarn build`, then
`node scripts/screenshots.mjs` (or name the scenes: `band`, `list`).

tsoundkit-shots films one app in one pane, and a jam is a tmux window of
several, so this runs the jam the way a person sees it: tmusic starts its
apps on a tmux server of its own (TMUSIC_TMUX_SOCKET) and attaches to it,
inside a pane of an outer, private tmux of 160×48. That outer pane then
holds the whole window, borders and all, and tSoundKit's shots engine draws
it as an SVG terminal window and films it into a GIF.

Nothing plays aloud: the apps stream to a silent stand-in for SoX, and the
only players on PATH are silent. Every scene gets a home and runtime folder
of its own, so your settings, your last jam and any jam or tFx you have
running are left alone. Only the two tmux servers started here, and the
apps they run, are stopped at the end.
*/
/* eslint-disable no-await-in-loop -- Keys and frames go to the jam one at a time, in order. */
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import {
  findSvgDecoder,
  parseScreen,
  removeWhenSettled,
  renderSvg,
  runParent,
  svgToPngCommand,
  trimScreen,
  writeSilentPlayers,
} from '@gfargo/tsoundkit/shots'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const bin = path.join(root, 'dist', 'bin.js')
const media = path.join(root, 'media')
const SIZE = [160, 48]
const TEMPO = '110'

const problems = fs.existsSync(bin)
  ? []
  : ['No dist/bin.js: run yarn build first.']

if (spawnSync('tmux', ['-V']).status !== 0) {
  problems.push('tmux is not installed.')
}

const decoder = findSvgDecoder()
if ('problem' in decoder) {
  problems.push(decoder.problem)
}

for (const app of ['tdrums', 'tbass', 'tsynth', 'tfx']) {
  if (spawnSync('sh', ['-c', `command -v ${app}`]).status !== 0) {
    problems.push(`${app} is not on PATH: npm install --global @gfargo/${app}`)
  }
}

if (problems.length > 0) {
  console.error(problems.join('\n'))
  process.exit(1)
}

const run = fs.mkdtempSync(path.join(runParent(), 'tmusic-shots-'))
const pids = new Set()

// A scene's own folders and environment, as tsoundkit-shots gives its scenes.
const prepare = (name, index) => {
  const home = path.join(run, 'homes', name)
  // Short, for the tFx, sync and tmux sockets kept in it.
  const runtime = path.join(run, `r${index}`)
  const players = path.join(run, 'players')
  fs.mkdirSync(path.join(home, 'config'), { recursive: true })
  fs.mkdirSync(runtime, { recursive: true, mode: 0o700 })
  const player = writeSilentPlayers(players)
  // The jam's own tmux reads this: no status line, so the window is all panes.
  fs.writeFileSync(path.join(home, '.tmux.conf'), 'set -g status off\n')
  const environment = {
    HOME: home,
    XDG_CONFIG_HOME: path.join(home, 'config'),
    XDG_DATA_HOME: path.join(home, 'data'),
    XDG_STATE_HOME: path.join(home, 'state'),
    XDG_CACHE_HOME: path.join(home, 'cache'),
    XDG_RUNTIME_DIR: runtime,
    TMPDIR: runtime,
    TMUX_TMPDIR: runtime,
    TMUSIC_TMUX_SOCKET: 'jam',
    TERM: 'xterm-256color',
    LANG: process.env.LANG || 'en_US.UTF-8',
    PATH: [players, process.env.PATH ?? '/usr/bin:/bin'].join(path.delimiter),
  }
  return { home, runtime, player, environment }
}

const tmuxWith =
  (prefix, environment = {}) =>
  (...arguments_) =>
    execFileSync('tmux', [...prefix, ...arguments_], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, ...environment, TMUX: '' },
    })

const tryRun = (tmux, ...arguments_) => {
  try {
    return tmux(...arguments_)
  } catch {
    return undefined
  }
}

const hide = (text, home) => text.replaceAll(home, '~')

// Opens a jam in the outer tmux and waits until each of its `count` apps
// has drawn. Gives what's needed to play it, capture it and close it again.
const openJam = async (name, index, words, count) => {
  const { home, runtime, player, environment } = prepare(name, index)
  const outer = tmuxWith(['-S', path.join(runtime, 'outer'), '-f', '/dev/null'])
  const inner = tmuxWith(['-L', 'jam'], { TMUX_TMPDIR: runtime, HOME: home })
  const command = [
    'env',
    '-i',
    ...Object.entries(environment).map(([key, value]) => `${key}=${value}`),
    process.execPath,
    bin,
    ...words,
    '--tempo',
    TEMPO,
    // A controller that is plugged in is left alone.
    '--midi',
    'off',
    '--',
    '--stream',
    player,
  ]
  // No echo, so nothing typed lands on the screen, and the pane stays once
  // tmusic's client has gone.
  outer(
    'new-session',
    '-d',
    '-s',
    'outer',
    '-x',
    String(SIZE[0]),
    '-y',
    String(SIZE[1]),
    '-c',
    home,
    'sh',
    '-c',
    'stty -echo; "$@"; exec sleep 3600',
    'sh',
    ...command
  )
  outer('set-option', '-t', 'outer', 'status', 'off')
  outer(
    'resize-window',
    '-t',
    'outer',
    '-x',
    String(SIZE[0]),
    '-y',
    String(SIZE[1])
  )
  pids.add(Number(outer('display-message', '-p', '-t', 'outer', '#{pane_pid}')))

  const panes = {}
  for (let tries = 0; tries < 300; tries++) {
    const listed = tryRun(
      inner,
      'list-panes',
      '-a',
      '-F',
      '#{pane_title}\t#{pane_id}\t#{pane_pid}'
    )
    const found = (listed ?? '')
      .trim()
      .split('\n')
      .map((line) => line.split('\t', 3))
      .filter(([title, id]) => title && id)
    for (const [title, id, pid] of found) {
      panes[title] = id
      pids.add(Number(pid))
    }

    const drawn = () =>
      Object.values(panes).every(
        (id) =>
          (tryRun(inner, 'capture-pane', '-p', '-t', id) ?? '').trim() !== ''
      )
    if (Object.keys(panes).length === count && drawn()) {
      break
    }

    await sleep(50)
  }

  const capture = () =>
    hide(
      outer('capture-pane', '-t', 'outer', '-p', '-e', '-N').replace(
        /\n$/v,
        ''
      ),
      home
    )
  const plain = (title) => inner('capture-pane', '-p', '-t', panes[title])
  const send = (title, ...keys) =>
    inner('send-keys', '-t', panes[title], ...keys)
  const close = () => {
    tryRun(inner, 'kill-session', '-t', '=tmusic')
    tryRun(outer, 'kill-session', '-t', '=outer')
  }

  return { panes, capture, plain, send, close }
}

const waitFor = async (check, timeoutMs = 8000) => {
  for (let waited = 0; waited < timeoutMs; waited += 100) {
    if (check()) {
      return true
    }

    await sleep(100)
  }

  return false
}

const toPng = (svg, png, scale) => {
  const width = Number(
    /width="(?<width>\d+)"/v.exec(fs.readFileSync(svg, 'utf8'))?.groups?.width
  )
  const [command, arguments_] = svgToPngCommand(
    decoder.decoder,
    svg,
    png,
    Math.round(width * scale)
  )
  execFileSync(command, arguments_)
}

const writeGif = (file, frames, scale) => {
  const folder = path.join(run, 'frames')
  fs.mkdirSync(folder, { recursive: true })
  const list = []
  for (const [index, { svg, hold }] of frames.entries()) {
    const svgFile = path.join(folder, `${String(index).padStart(4, '0')}.svg`)
    const pngFile = svgFile.replace(/\.svg$/v, '.png')
    fs.writeFileSync(svgFile, svg)
    toPng(svgFile, pngFile, scale)
    list.push(`file '${pngFile}'`, `duration ${hold / 1000}`)
  }

  // The last frame is listed twice, as ffmpeg's concat format wants.
  list.push(list.at(-2))
  const listFile = path.join(folder, 'frames.txt')
  fs.writeFileSync(listFile, `${list.join('\n')}\n`)
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-y',
    '-f',
    'concat',
    '-safe',
    '0',
    '-i',
    listFile,
    '-filter_complex',
    'split[a][b];[a]palettegen=max_colors=64:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle',
    file,
  ])
  // Lossless: only the cells that change are kept from frame to frame.
  if (spawnSync('gifsicle', ['--version']).status === 0) {
    execFileSync('gifsicle', ['-O3', '--batch', file])
  }
}

const made = []
const write = (file, text) => {
  fs.writeFileSync(path.join(media, file), text)
  made.push(`media/${file}`)
}

// The band preset, playing: tDrums leads, tBass and tSynth follow it, and
// tFx takes every app's send at the side.
const band = async (index) => {
  const jam = await openJam('band', index, ['band'], 4)
  try {
    // TDrums on its step grid, on a pattern with a snare and open hats.
    jam.send('tDrums', 'Tab')
    await sleep(200)
    jam.send('tDrums', '-l', '4')
    await sleep(200)
    // TBass waits for the beat, then both start on it.
    jam.send('tBass', 'Space')
    await sleep(200)
    jam.send('tDrums', 'Space')
    await waitFor(() => jam.plain('tBass').includes('▶ playing'))
    // A first note on tSynth: each app says once that it guesses key
    // releases here, and that note clears before the pictures.
    jam.send('tSynth', '-l', 'a')
    await waitFor(
      () =>
        !/Key releases/v.test(
          ['tDrums', 'tBass', 'tSynth']
            .map((title) => jam.plain(title))
            .join('')
        ),
      12_000
    )
    await sleep(300)

    // A tune on tSynth, a key held for each note as a terminal repeats it,
    // while the frames are taken: C minor, two bars at 110 BPM.
    const beat = 60_000 / Number(TEMPO)
    const tune = ['g', 'g', 'e', 'f', 'g', 'u', 'k', 'g']
    const frameMs = 150
    const frames = []
    let still
    const started = Date.now()
    let nextFrame = started
    for (;;) {
      const now = Date.now() - started
      const note = Math.floor(now / beat)
      if (note >= tune.length) {
        break
      }

      // A short gap before each note, so each one reads as its own.
      if (now - note * beat < beat * 0.85) {
        jam.send('tSynth', '-l', tune[note])
      }

      if (Date.now() >= nextFrame) {
        const text = jam.capture()
        frames.push({ text, hold: frameMs })
        // The still: the fifth note, held, a bar in.
        if (
          note === 4 &&
          still === undefined &&
          now - note * beat > beat * 0.3
        ) {
          still = text
        }

        nextFrame += frameMs
      }

      await sleep(35)
    }

    const title = 'tmusic band'
    const svg = renderSvg(parseScreen(still ?? frames.at(-1).text, SIZE), title)
    write('tmusic-band.svg', svg)
    toPng(
      path.join(media, 'tmusic-band.svg'),
      path.join(media, 'tmusic-band@2x.png'),
      2
    )
    made.push('media/tmusic-band@2x.png')
    writeGif(
      path.join(media, 'tmusic-band.gif'),
      frames.map(({ text, hold }) => ({
        svg: renderSvg(parseScreen(text, SIZE), title),
        hold,
      })),
      1
    )
    made.push('media/tmusic-band.gif')
  } finally {
    jam.close()
  }
}

// `tmusic list`, as text, for the readme's usage section.
const list = async (index) => {
  const { home, environment } = prepare('list', index)
  const output = execFileSync(process.execPath, [bin, 'list'], {
    encoding: 'utf8',
    env: environment,
  })
  const lines = [
    `\u{1B}[2m$\u{1B}[0m tmusic list`,
    '',
    ...hide(output, home).trimEnd().split('\n'),
  ]
  const columns = Math.max(...lines.map((line) => line.length)) + 2
  const screen = trimScreen(
    parseScreen(lines.map((line) => ` ${line}`).join('\n'), [
      columns,
      lines.length,
    ])
  )
  write('tmusic-list.svg', renderSvg(screen, 'tmusic list'))
}

const SCENES = { band, list }
const wanted = process.argv.slice(2)
const unknown = wanted.filter((name) => !Object.hasOwn(SCENES, name))
if (unknown.length > 0) {
  console.error(
    `No scene called ${unknown.join(', ')}: try ${Object.keys(SCENES).join(', ')}`
  )
  process.exit(2)
}

fs.mkdirSync(media, { recursive: true })
try {
  for (const [index, name] of (wanted.length > 0
    ? wanted
    : Object.keys(SCENES)
  ).entries()) {
    await SCENES[name](index)
  }
} finally {
  // Stops only the apps started here, once they've had a chance to quit.
  await removeWhenSettled(run, { pids: [...pids].filter((pid) => pid > 0) })
}

for (const file of made) {
  console.log(file)
}
