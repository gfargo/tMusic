import { andList } from '@gfargo/tsoundkit/help-text'
import {
  paneScript,
  shellLine,
  shellQuote,
  type AppCommand,
  type Which,
} from './commands.js'

/**
A terminal that can open a tab or window from the command line.
*/
export type Opener = {
  readonly name: string
  /**
  The command that opens one app, in jam order, as separate words.
  */
  readonly open: (script: string, title: string) => readonly string[]
  /**
  What to check if opening fails.
  */
  readonly hint: string
}

const appleScriptString = (text: string): string =>
  `"${text.replaceAll('\\', '\\\\').replaceAll('"', String.raw`\"`)}"`

/**
The terminal tmusic runs in, if it can open tabs or windows for the apps:
kitty (`kitty @ launch`), WezTerm (`wezterm cli spawn`), iTerm2 and
macOS Terminal (both through osascript).
*/
export const detectOpener = (
  environment: NodeJS.ProcessEnv,
  which: Which
): Opener | undefined => {
  const program = environment['TERM_PROGRAM']
  if (
    (environment['KITTY_WINDOW_ID'] !== undefined ||
      environment['TERM'] === 'xterm-kitty') &&
    which('kitty') !== undefined
  ) {
    return {
      name: 'kitty',
      open: (script, title) => [
        'kitty',
        '@',
        'launch',
        '--type=tab',
        '--tab-title',
        title,
        'sh',
        '-c',
        script,
      ],
      hint: 'kitty opens tabs from the command line only with allow_remote_control set in kitty.conf.',
    }
  }

  if (
    (program === 'WezTerm' || environment['WEZTERM_PANE'] !== undefined) &&
    which('wezterm') !== undefined
  ) {
    return {
      name: 'WezTerm',
      open: (script) => ['wezterm', 'cli', 'spawn', '--', 'sh', '-c', script],
      hint: 'wezterm cli spawn needs to run inside WezTerm.',
    }
  }

  if (program === 'iTerm.app' && which('osascript') !== undefined) {
    return {
      name: 'iTerm2',
      open: (script) => [
        'osascript',
        '-e',
        'tell application "iTerm2"',
        '-e',
        'tell current window',
        '-e',
        'create tab with default profile',
        '-e',
        `tell current session to write text ${appleScriptString(`sh -c ${shellQuote(script)}`)}`,
        '-e',
        'end tell',
        '-e',
        'end tell',
      ],
      hint: 'macOS may ask to let your terminal control iTerm2: allow it under System Settings, Privacy & Security, Automation.',
    }
  }

  if (program === 'Apple_Terminal' && which('osascript') !== undefined) {
    return {
      name: 'Terminal',
      open: (script) => [
        'osascript',
        '-e',
        `tell application "Terminal" to do script ${appleScriptString(`sh -c ${shellQuote(script)}`)}`,
      ],
      hint: 'macOS may ask to let your terminal control Terminal: allow it under System Settings, Privacy & Security, Automation.',
    }
  }

  return undefined
}

/**
Where each app comes from, a line each.
*/
export const sourceLines = (
  commands: readonly AppCommand[],
  tempo?: string
): string[] => {
  const width = Math.max(...commands.map((command) => command.app.title.length))
  return commands.map((command) => {
    const from =
      command.source === 'installed'
        ? `installed (${command.path})`
        : `not installed, runs with npx -y ${command.app.packageName}@latest`
    const role = command.leads
      ? `, leads the beat${tempo === undefined ? '' : ` at ${tempo} BPM`}`
      : command.app.sync
        ? ''
        : ', plays on its own clock (it has no --sync)'
    return `  ${command.app.title.padEnd(width)}  ${from}${role}`
  })
}

/**
The commands to type, one per terminal, for a jam without tmux.
*/
export const plainText = (
  commands: readonly AppCommand[],
  {
    reason,
    opener,
    openWords,
  }: {
    reason: 'no-tmux' | 'flag'
    opener?: Opener
    /**
    The words after `tmusic` that open this jam in tabs (`--open`).
    */
    openWords?: readonly string[]
  }
): string => {
  const leader = commands.find((command) => command.leads)
  const lines = [
    reason === 'no-tmux'
      ? "tmux isn't installed, so here are the commands to run, one per terminal:"
      : 'Run these, one per terminal:',
    '',
    ...commands.map(
      (command, index) => `  ${index + 1}. ${shellLine(command.argv)}`
    ),
    '',
    ...(leader !== undefined && commands.length > 1
      ? [
          `Start ${leader.app.title} first and the others once it's playing: the first app started leads the beat, and the rest follow its tempo.`,
        ]
      : []),
    ...(opener !== undefined && openWords !== undefined
      ? [
          `${opener.name} can open them for you, each in a tab of its own: ${shellLine(['tmusic', ...openWords])}`,
        ]
      : []),
    'Ctrl+C in each one quits that app.',
    ...(reason === 'no-tmux'
      ? [
          'With tmux installed (brew install tmux, apt install tmux), tmusic opens them all in one window.',
        ]
      : []),
  ]
  return lines.join('\n')
}

/**
The commands that open each app with this terminal, leader first.
*/
export const openCommands = (
  commands: readonly AppCommand[],
  opener: Opener,
  syncAddress: string
): Array<readonly string[]> => {
  const leader = commands.find((command) => command.leads)
  return commands.map((command) =>
    opener.open(
      paneScript(command, {
        syncAddress,
        leaderTitle: leader?.app.title,
      }),
      command.app.title
    )
  )
}

export const appNames = (
  commands: ReadonlyArray<Pick<AppCommand, 'app'>>
): string => andList(commands.map((command) => command.app.title))
