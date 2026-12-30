/**
Run on its own beside a jam: ask npm for the latest versions of the packages
named, so they're known by the time the jam ends.
*/
import process from 'node:process'
import { latestVersions } from '@gfargo/tsoundkit/updates'

await latestVersions(process.argv.slice(2))
