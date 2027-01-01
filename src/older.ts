import fs from 'node:fs'
import path from 'node:path'
import {
  installedPackage,
  isNewer,
  type Installed,
} from '@gfargo/tsoundkit/updates'
import { FX_NAME, GUIDE_NAME, type App } from './apps.js'
import type { Which } from './commands.js'

/*
Apps of different ages in one jam. An older one starts and keeps the beat, but
quietly leaves out what its tSoundKit didn't know yet, which looks like a fault
of the jam. So a jam says which app that is, and what it can't do.
*/

export type FoundApp = {
  readonly title: string
  readonly version: string
  /**
  The version of tSoundKit it runs on.
  */
  readonly kit: string
}

/**
An app's own tSoundKit: inside its folder, or beside it where npm has put it
with the packages that share it.
*/
const kitOf = ({ folder }: Installed): string | undefined => {
  const places = [
    path.join(folder, 'node_modules', '@gfargo', 'tsoundkit'),
    path.join(path.dirname(folder), 'tsoundkit'),
  ]
  for (const place of places) {
    const file = path.join(place, 'package.json')
    if (fs.existsSync(file)) {
      return installedPackage(file)?.version
    }
  }

  return undefined
}

/**
The app a jam runs and the tSoundKit it is made with, or undefined when it
isn't installed (npx gets the latest) or that can't be told.
*/
export const findInstalled = (app: App, which: Which): FoundApp | undefined => {
  const file = which(app.bin)
  const found = file === undefined ? undefined : installedPackage(file)
  const kit = found === undefined ? undefined : kitOf(found)
  return found === undefined || kit === undefined
    ? undefined
    : { title: app.title, version: found.version, kit }
}

/**
The apps with no notes to keep to a key.
*/
const KEYLESS: ReadonlySet<string> = new Set(['tdrums', 'tsampler', 'tfx'])

type Need = {
  /**
  The first tSoundKit that can.
  */
  readonly since: string
  readonly cannot: string
  readonly matters: (app: App, apps: readonly App[]) => boolean
}

const has = (apps: readonly App[], name: string): boolean =>
  apps.some((app) => app.name === name)

const NEEDS: readonly Need[] = [
  {
    since: '0.42.0',
    cannot: "follow the jam's key",
    matters: (app) => !KEYLESS.has(app.bin),
  },
  {
    since: '0.43.0',
    cannot: 'play with tGuide',
    matters: (app, apps) =>
      has(apps, GUIDE_NAME) && app.name !== GUIDE_NAME && !KEYLESS.has(app.bin),
  },
  {
    since: '0.44.0',
    cannot: 'share levels with tFx',
    matters: (app, apps) => has(apps, FX_NAME) && app.name !== FX_NAME,
  },
  {
    since: '0.44.0',
    cannot: "show the other apps' levels",
    matters: (app) => app.name === FX_NAME,
  },
  {
    since: '0.45.0',
    cannot: 'play beside another of itself',
    matters: (app, apps) =>
      apps.filter(({ bin }) => bin === app.bin).length > 1,
  },
]

/**
One line for each app too old to do all this jam does, or nothing.
*/
export const olderLines = (
  apps: readonly App[],
  find: (app: App) => FoundApp | undefined
): string[] => {
  const lines = new Set<string>()
  for (const app of apps) {
    const found = find(app)
    if (found === undefined) {
      continue
    }

    const cannot = NEEDS.filter(
      ({ since, matters }) => isNewer(since, found.kit) && matters(app, apps)
    ).map((need) => need.cannot)
    if (cannot.length > 0) {
      lines.add(
        `${found.title} ${found.version} is too old to ${cannot.join(' or ')}. Run tmusic update`
      )
    }
  }

  return [...lines]
}
