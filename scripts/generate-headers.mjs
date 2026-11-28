#!/usr/bin/env node
// Generates vercel.json from deploy/csp.json. `--check` fails if vercel.json is out of date.
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { buildVercelConfig } from '../deploy/headers.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const config = JSON.parse(readFileSync(join(root, 'deploy/csp.json'), 'utf8'))
const next = JSON.stringify(buildVercelConfig(config), null, 2) + '\n'
const target = join(root, 'vercel.json')

if (process.argv.includes('--check')) {
  const current = existsSync(target) ? readFileSync(target, 'utf8') : ''
  if (current !== next) {
    console.error(
      'vercel.json is out of date with deploy/csp.json. Run `npm run headers:generate`.',
    )
    process.exit(1)
  }
  console.log('vercel.json matches deploy/csp.json')
} else {
  writeFileSync(target, next)
  console.log('wrote vercel.json')
}
