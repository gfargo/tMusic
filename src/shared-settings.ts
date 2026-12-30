import fs from 'node:fs'
import path from 'node:path'

/**
What tSoundKit's own settings file holds, which every app reads as it
starts. No file is no settings; one that can't be read throws.
*/
export const readSettings = (file: string): Record<string, unknown> => {
  let text: string
  try {
    text = fs.readFileSync(file, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return {}
    }

    throw error
  }

  const settings: unknown = JSON.parse(text)
  if (
    typeof settings !== 'object' ||
    settings === null ||
    Array.isArray(settings)
  ) {
    throw new TypeError('it holds no settings')
  }

  return settings as Record<string, unknown>
}

/**
Set one of them, and keep the rest as they are.
*/
export const writeSetting = (
  file: string,
  name: string,
  value: unknown
): void => {
  const settings = readSettings(file)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(
    file,
    `${JSON.stringify({ ...settings, [name]: value }, undefined, 2)}\n`
  )
}
