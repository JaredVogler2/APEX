#!/usr/bin/env node
// Generates vercel.json from deploy/csp.json. `--check` fails if vercel.json is out of date.
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { buildVercelConfig } from '../deploy/headers.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const config = JSON.parse(readFileSync(join(root, 'deploy/csp.json'), 'utf8'))
const next = buildVercelConfig(config)
const target = join(root, 'vercel.json')

if (process.argv.includes('--check')) {
  let current
  try {
    current = JSON.parse(readFileSync(target, 'utf8'))
  } catch {
    console.error('vercel.json is missing or invalid. Run `npm run headers:generate`.')
    process.exit(1)
  }
  // Vercel can reserialize the configuration before running the build command.
  if (!isDeepStrictEqual(current, next)) {
    const changed = [...new Set([...Object.keys(current ?? {}), ...Object.keys(next)])].filter(
      (key) => !isDeepStrictEqual(current?.[key], next[key]),
    )
    console.error(
      'vercel.json is out of date with deploy/csp.json. Run `npm run headers:generate`.',
    )
    console.error(`Differing fields: ${changed.join(', ') || '(root value)'}`)
    process.exit(1)
  }
  console.log('vercel.json matches deploy/csp.json')
} else {
  writeFileSync(target, JSON.stringify(next, null, 2) + '\n')
  console.log('wrote vercel.json')
}
