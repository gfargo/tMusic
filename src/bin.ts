#!/usr/bin/env node
import { runBin } from '@gfargo/tsoundkit/cli'

// Tmusic prints and starts other apps; it never takes over the screen, so it
// needs no terminal check of its own.
await runBin(async () => import('./cli.js'))
