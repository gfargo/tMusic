import { FX_PLACES } from './layout.js'

/**
The command-line flags, as meow reads them. The yes/no ones have no
default, so `tmusic again` can tell a flag typed now from one kept with
the last jam.
*/
export const FLAGS = {
  tempo: { type: 'number', shortFlag: 't' },
  // `--no-fx` turns it off.
  fx: { type: 'boolean' },
  // Which devices, as the apps read it: `auto`, `off` or part of a name, and
  // after a colon the parts of them.
  midi: { type: 'string' },
  // The apps that get the keys, the pads and the knobs.
  midiKeys: { type: 'string' },
  midiPads: { type: 'string' },
  midiKnobs: { type: 'string' },
  // The scale every app plays in, over the one `tmusic key` keeps. `off` is none.
  key: { type: 'string' },
  // `--no-tmux` turns it off.
  tmux: { type: 'boolean' },
  open: { type: 'boolean' },
  fxAt: { type: 'string', choices: [...FX_PLACES] as string[] },
  dryRun: { type: 'boolean' },
  // For `tmusic update`: don't ask first.
  yes: { type: 'boolean', shortFlag: 'y' },
} as const

export const LAUNCH = {
  name: 'tmusic',
  flags: FLAGS,
} as const

export const MIN_TEMPO = 40
export const MAX_TEMPO = 240

/**
Why a tempo can't be used, or nothing when it can. Every app that leads
plays from 40 to 240 BPM.
*/
export const tempoProblem = (tempo: string): string | undefined => {
  const value = Number(tempo)
  return tempo.trim() !== '' &&
    Number.isFinite(value) &&
    value >= MIN_TEMPO &&
    value <= MAX_TEMPO
    ? undefined
    : `--tempo must be a number from ${MIN_TEMPO} to ${MAX_TEMPO}` +
        // What was typed is lost by then when it isn't a number.
        (Number.isNaN(value) ? '' : `, not ${tempo}`)
}
