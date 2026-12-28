/**
The command line in two parts: tmusic's own words, and the flags after `--`
that go to the apps.
*/
export const splitAtDashes = (
  words: readonly string[]
): { own: string[]; passThrough: string[] } => {
  const at = words.indexOf('--')
  return at === -1
    ? { own: [...words], passThrough: [] }
    : { own: words.slice(0, at), passThrough: words.slice(at + 1) }
}

/**
Take the tempo out of the flags for the apps, as `--tempo 110`,
`--tempo=110`, `-t 110` or `-t110`: it goes to the leader alone, which
hands it to the others over the shared beat. The last one typed wins.
*/
export const takeTempo = (
  flags: readonly string[]
): { tempo: string | undefined; rest: string[] } => {
  const rest: string[] = []
  let tempo: string | undefined
  for (let index = 0; index < flags.length; index++) {
    const word = flags[index]!
    if (word === '--tempo' || word === '-t') {
      const value = flags[index + 1]
      if (value !== undefined) {
        tempo = value
        index++
        continue
      }
    }

    if (word.startsWith('--tempo=')) {
      tempo = word.slice('--tempo='.length)
      continue
    }

    if (/^-t\d/v.test(word)) {
      tempo = word.slice(2)
      continue
    }

    rest.push(word)
  }

  return { tempo, rest }
}

/**
Take `--midi` out of the flags for the apps, as `--midi off` or `--midi=off`,
since tmusic gives each app its own and an app stops on a flag it gets
twice. The last one typed wins, and one with no value reads as empty.
*/
export const takeMidi = (
  flags: readonly string[]
): { midi: string | undefined; rest: string[] } => {
  const rest: string[] = []
  let midi: string | undefined
  for (let index = 0; index < flags.length; index++) {
    const word = flags[index]!
    if (word === '--midi') {
      const value = flags[index + 1]
      if (value === undefined || value.startsWith('--')) {
        midi = ''
      } else {
        midi = value
        index++
      }
    } else if (word.startsWith('--midi=')) {
      midi = word.slice('--midi='.length)
    } else {
      rest.push(word)
    }
  }

  return { midi, rest }
}
