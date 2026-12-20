import test from 'ava'
import { appCommands } from '../commands.js'
import { readLineup } from '../lineup.js'
import { detectOpener, openCommands, plainText, sourceLines } from '../plain.js'

const commands = (installed: string[] = []) => {
  const read = readLineup(['band'])
  if (!read.ok) {
    throw new Error(read.problem)
  }

  return appCommands(read.lineup, {
    which: (bin) =>
      installed.includes(bin) ? `/usr/local/bin/${bin}` : undefined,
    passThrough: ['--output', 'sox'],
    tempo: '110',
  })
}

const has = (bins: string[]) => (bin: string) =>
  bins.includes(bin) ? `/usr/bin/${bin}` : undefined

test('without tmux, the commands to run, one per terminal', (t) => {
  t.is(
    plainText(commands(['tdrums', 'tfx']), { reason: 'no-tmux' }),
    [
      "tmux isn't installed, so here are the commands to run, one per terminal:",
      '',
      '  1. tdrums --sync --output sox --tempo 110',
      '  2. npx -y @gfargo/tbass@latest --sync --output sox',
      '  3. npx -y @gfargo/tsynth@latest --sync --output sox',
      '  4. tfx --sync --output sox',
      '',
      "Start tDrums first and the others once it's playing: the first app started leads the beat, and the rest follow its tempo.",
      'Ctrl+C in each one quits that app.',
      'With tmux installed (brew install tmux, apt install tmux), tmusic opens them all in one window.',
    ].join('\n')
  )
})

test('a terminal that opens tabs is offered with --open', (t) => {
  const opener = detectOpener({ TERM_PROGRAM: 'iTerm.app' }, has(['osascript']))
  const text = plainText(commands(), {
    reason: 'flag',
    opener,
    openWords: ['band', '--open'],
  })
  t.true(text.startsWith('Run these, one per terminal:'))
  t.true(
    text.includes(
      'iTerm2 can open them for you, each in a tab of its own: tmusic band --open'
    )
  )
  t.false(text.includes('With tmux installed'))
})

test('where each app comes from', (t) => {
  t.deepEqual(sourceLines(commands(['tdrums']), '110'), [
    '  tDrums  installed (/usr/local/bin/tdrums), leads the beat at 110 BPM',
    '  tBass   not installed, runs with npx -y @gfargo/tbass@latest',
    '  tSynth  not installed, runs with npx -y @gfargo/tsynth@latest',
    '  tFx     not installed, runs with npx -y @gfargo/tfx@latest',
  ])
})

test('the terminals that open tabs from the command line', (t) => {
  t.is(detectOpener({ KITTY_WINDOW_ID: '1' }, has(['kitty']))?.name, 'kitty')
  t.is(detectOpener({ KITTY_WINDOW_ID: '1' }, has([])), undefined)
  t.is(
    detectOpener({ TERM_PROGRAM: 'WezTerm' }, has(['wezterm']))?.name,
    'WezTerm'
  )
  t.is(
    detectOpener({ TERM_PROGRAM: 'Apple_Terminal' }, has(['osascript']))?.name,
    'Terminal'
  )
  t.is(detectOpener({ TERM_PROGRAM: 'vscode' }, has(['osascript'])), undefined)
  t.is(detectOpener({}, has(['kitty', 'wezterm', 'osascript'])), undefined)
})

test('opening tabs: one command each, the leader first', (t) => {
  const kitty = detectOpener({ KITTY_WINDOW_ID: '1' }, has(['kitty']))!
  const opened = openCommands(commands(['tdrums']), kitty, '/tmp/s.sock')
  t.is(opened.length, 4)
  t.deepEqual(opened[0]!.slice(0, 6), [
    'kitty',
    '@',
    'launch',
    '--type=tab',
    '--tab-title',
    'tDrums',
  ])
  t.true(opened[0]![8]!.startsWith('/usr/local/bin/tdrums --sync'))
  t.true(opened[1]![8]!.includes('[ ! -S /tmp/s.sock ]'))

  const wezterm = detectOpener({ TERM_PROGRAM: 'WezTerm' }, has(['wezterm']))!
  t.deepEqual(
    openCommands(commands(), wezterm, '/tmp/s.sock')[0]!.slice(0, 6),
    ['wezterm', 'cli', 'spawn', '--', 'sh', '-c']
  )
})

test('AppleScript strings are escaped', (t) => {
  const terminal = detectOpener(
    { TERM_PROGRAM: 'Apple_Terminal' },
    has(['osascript'])
  )!
  const [argv] = openCommands(commands(), terminal, '/tmp/s.sock')
  const script = argv![2]!
  t.true(script.startsWith('tell application "Terminal" to do script "sh -c '))
  t.true(script.endsWith('"'))
  // The pane script's own double quotes are escaped for AppleScript.
  t.true(script.includes(String.raw`\"$status\"`))
})
