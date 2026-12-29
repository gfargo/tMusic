import { spawnSync } from 'node:child_process'
import process from 'node:process'
import { leafOrder, tmuxLayout, type Layout, type Size } from './layout.js'

/**
Everything tmusic says to tmux goes through here, so tests can stand in a
fake for tmux, or point a real one at a server of their own.
*/
export type RunResult = {
  readonly status: number
  readonly stdout: string
  readonly stderr: string
}

export type TmuxRunner = {
  /**
  Run `tmux` with these arguments and wait for it.
  */
  run: (args: readonly string[]) => RunResult
  /**
  Run `tmux` with these arguments on this terminal, such as `attach`.
  */
  interactive: (args: readonly string[]) => number
}

/**
The real tmux. `socket` puts it on a server of its own (`tmux -L`), as the
tests do.
*/
export const systemTmux = ({
  command = 'tmux',
  socket,
  environment = process.env,
}: {
  command?: string
  socket?: string
  environment?: NodeJS.ProcessEnv
} = {}): TmuxRunner => {
  const prefix = socket === undefined ? [] : ['-L', socket]
  // On a server of its own, tmux mustn't take TMUX to mean the user's.
  const env: NodeJS.ProcessEnv = { ...environment }
  if (socket !== undefined) {
    delete env['TMUX']
  }

  return {
    run(args) {
      const result = spawnSync(command, [...prefix, ...args], {
        encoding: 'utf8',
        env,
      })
      return {
        status: result.error === undefined ? (result.status ?? 1) : 127,
        stdout: result.stdout ?? '',
        stderr: result.error?.message ?? result.stderr ?? '',
      }
    },
    interactive(args) {
      const result = spawnSync(command, [...prefix, ...args], {
        stdio: 'inherit',
        env,
      })
      return result.status ?? 1
    },
  }
}

export const SESSION = 'tmusic'
export const WINDOW = 'tmusic'

export class TmuxError extends Error {}

export type Pane = {
  readonly title: string
  /**
  The command, as separate words, run without a shell.
  */
  readonly command: readonly string[]
}

export type Started = {
  readonly session: string
  readonly windowId: string
  /**
  Whether tmusic made the session, or added a window to the one it was run in.
  */
  readonly made: 'session' | 'window'
  readonly paneIds: readonly string[]
}

export class Tmux {
  constructor(private readonly runner: TmuxRunner) {}

  /**
  Whether tmux runs at all.
  */
  available(): boolean {
    return this.runner.run(['-V']).status === 0
  }

  hasSession(name: string): boolean {
    return this.runner.run(['has-session', '-t', `=${name}`]).status === 0
  }

  /**
  The size of the window tmusic is run in, inside tmux.
  */
  currentWindowSize(): Size | undefined {
    const result = this.runner.run([
      'display-message',
      '-p',
      '#{window_width} #{window_height}',
    ])
    return result.status === 0 ? parseSize(result.stdout) : undefined
  }

  /**
  Whether tmux takes a row of the window for its status line, for a new
  session. Without a server to ask, it's tmux's default: it does.
  */
  statusRows(): number {
    const result = this.runner.run(['show-options', '-gv', 'status'])
    if (result.status !== 0) {
      return 1
    }

    const value = result.stdout.trim()
    if (value === 'off') {
      return 0
    }

    return /^[2-5]$/v.test(value) ? Number(value) : 1
  }

  windowSize(windowId: string): Size | undefined {
    const result = this.runner.run([
      'display-message',
      '-p',
      '-t',
      windowId,
      '#{window_width} #{window_height}',
    ])
    return result.status === 0 ? parseSize(result.stdout) : undefined
  }

  /**
  Open the panes: in a new window of the session tmusic runs in (`inside`),
  or in a new detached session named `tmusic` of `size`. The panes are
  then laid out by `layoutFor`, given the window's real size; when that
  gives nothing, the window is closed again and the size is returned. The pane
  numbered `front` is the one typed into at first.
  */
  start(
    panes: readonly Pane[],
    {
      inside,
      size,
      front = 0,
      layoutFor,
    }: {
      inside: boolean
      size: Size
      front?: number
      layoutFor: (size: Size) => Layout | undefined
    }
  ): Started | { tooSmall: Size } {
    const [first, ...rest] = panes
    if (first === undefined) {
      throw new TmuxError('No panes to start')
    }

    const format = '#{session_name} #{window_id} #{pane_id}'
    const opened = inside
      ? this.must([
          'new-window',
          '-P',
          '-F',
          format,
          '-n',
          WINDOW,
          ...first.command,
        ])
      : this.must([
          'new-session',
          '-d',
          '-P',
          '-F',
          format,
          '-s',
          SESSION,
          '-n',
          WINDOW,
          '-x',
          String(size.columns),
          '-y',
          String(size.rows),
          ...first.command,
        ])
    const [session = SESSION, windowId = '', firstPane = ''] = opened
      .trim()
      .split(' ', 3)
    const close = () => {
      this.runner.run(
        inside
          ? ['kill-window', '-t', windowId]
          : ['kill-session', '-t', `=${session}`]
      )
    }

    try {
      // The apps quit with Ctrl+C on their own; tmux mustn't keep a pane
      // that ended, and the window keeps the name tmusic gave it.
      this.must(['set-option', '-w', '-t', windowId, 'remain-on-exit', 'off'])
      this.must(['set-option', '-w', '-t', windowId, 'automatic-rename', 'off'])
      // Going to a pane makes its app the one the controller plays, and tmux
      // tells the apps of it only with this on. It is a setting of the whole
      // server, but only programs that ask are told. A jam does without.
      this.runner.run(['set-option', '-s', 'focus-events', 'on'])
      const paneIds = [firstPane]
      this.must(['select-pane', '-t', firstPane, '-T', first.title])
      for (const pane of rest) {
        const id = this.must([
          'split-window',
          '-d',
          '-t',
          windowId,
          '-P',
          '-F',
          '#{pane_id}',
          ...pane.command,
        ]).trim()
        paneIds.push(id)
        this.must(['select-pane', '-t', id, '-T', pane.title])
        // Even the panes out after each one, so the next has room.
        this.must(['select-layout', '-t', windowId, 'tiled'])
      }

      const real = this.windowSize(windowId) ?? size
      const layout = layoutFor(real)
      if (layout === undefined) {
        close()
        return { tooSmall: real }
      }

      this.must([
        'select-layout',
        '-t',
        windowId,
        tmuxLayout(
          layout,
          paneIds.map((id) => Number(id.replace('%', '')))
        ),
      ])
      this.placePanes(
        windowId,
        leafOrder(layout.tree).map((pane) => paneIds[pane]!)
      )
      this.must(['select-pane', '-t', paneIds[front] ?? firstPane])
      return {
        session,
        windowId,
        made: inside ? 'window' : 'session',
        paneIds,
      }
    } catch (error) {
      close()
      throw error
    }
  }

  /**
  Show the session on this terminal.
  */
  attach(session: string): number {
    return this.runner.interactive(['attach-session', '-t', `=${session}`])
  }

  /**
  End a jam: the window tmusic added, or the session it made. False when
  it's not there any more.
  */
  stop(started: Pick<Started, 'session' | 'windowId' | 'made'>): boolean {
    if (started.made === 'window') {
      const name = this.runner.run([
        'display-message',
        '-p',
        '-t',
        started.windowId,
        '#{window_name}',
      ])
      if (name.status !== 0 || name.stdout.trim() !== WINDOW) {
        return false
      }

      return (
        this.runner.run(['kill-window', '-t', started.windowId]).status === 0
      )
    }

    return (
      this.runner.run(['kill-session', '-t', `=${started.session}`]).status ===
      0
    )
  }

  /**
  Tmux hands a layout's places to the panes in the window's own order, not
  by the ids in it, so swap the panes until each app is in its place.
  */
  private placePanes(windowId: string, wanted: readonly string[]): void {
    const current = this.must([
      'list-panes',
      '-t',
      windowId,
      '-F',
      '#{pane_id}',
    ])
      .trim()
      .split('\n')
    for (const [slot, id] of wanted.entries()) {
      const at = current.indexOf(id)
      const there = current[slot]
      if (at === -1 || there === undefined || at === slot) {
        continue
      }

      this.must(['swap-pane', '-d', '-s', id, '-t', there])
      current[at] = there
      current[slot] = id
    }
  }

  private must(args: readonly string[]): string {
    const result = this.runner.run(args)
    if (result.status !== 0) {
      throw new TmuxError(
        `tmux ${args[0]} failed: ${result.stderr.trim() === '' ? `exit code ${result.status}` : result.stderr.trim()}`
      )
    }

    return result.stdout
  }
}

const parseSize = (text: string): Size | undefined => {
  const [columns, rows] = text.trim().split(' ').map(Number)
  return columns !== undefined &&
    rows !== undefined &&
    Number.isSafeInteger(columns) &&
    Number.isSafeInteger(rows) &&
    columns > 0 &&
    rows > 0
    ? { columns, rows }
    : undefined
}
