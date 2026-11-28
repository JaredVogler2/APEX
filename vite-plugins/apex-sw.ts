import { createHash } from 'node:crypto'
import { readdirSync, statSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import type { Plugin } from 'vite'

const SW_ENTRY = 'src/sw/service-worker.ts'
const SW_FILE = 'sw.js'
const PRECACHE_RE = /(["'`])__APEX_PRECACHE_MANIFEST__\1/
const VERSION_RE = /__APEX_BUILD_VERSION__/
const EXCLUDE = [/\.map$/, /^robots\.txt$/, /^sw\.js$/]

function listFiles(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) out.push(...listFiles(full))
    else out.push(full)
  }
  return out
}

/**
 * Builds src/sw/service-worker.ts to /sw.js and injects the precache manifest (every emitted
 * asset plus public/ files) and a content-hash version. Only active for production builds.
 */
export function apexServiceWorker(root: string): Plugin {
  let isBuild = false
  return {
    name: 'apex-sw',
    enforce: 'post',
    config(_, env) {
      isBuild = env.command === 'build'
    },
    buildStart() {
      if (!isBuild) return
      this.emitFile({ type: 'chunk', id: join(root, SW_ENTRY), fileName: SW_FILE })
    },
    generateBundle(_, bundle) {
      if (!isBuild) return
      const hash = createHash('sha256')
      const files: string[] = []
      for (const [fileName, output] of Object.entries(bundle)) {
        if (EXCLUDE.some((re) => re.test(fileName))) continue
        files.push(fileName)
        hash.update(fileName)
        hash.update(
          output.type === 'chunk'
            ? output.code
            : typeof output.source === 'string'
              ? output.source
              : Buffer.from(output.source),
        )
      }
      const publicDir = join(root, 'public')
      for (const full of listFiles(publicDir)) {
        const rel = relative(publicDir, full).split(sep).join('/')
        if (EXCLUDE.some((re) => re.test(rel))) continue
        files.push(rel)
        hash.update(rel)
        hash.update(readFileSync(full))
      }
      const version = hash.digest('hex').slice(0, 16)
      const urls = [...new Set(files)].sort().map((f) => (f === 'index.html' ? '/' : `/${f}`))
      if (!urls.includes('/')) throw new Error('apex-sw: index.html missing from bundle')
      const sw = bundle[SW_FILE]
      if (!sw || sw.type !== 'chunk') throw new Error('apex-sw: service worker chunk missing')
      if (sw.imports.length > 0 || sw.dynamicImports.length > 0) {
        throw new Error('apex-sw: service worker must be self-contained (no imports)')
      }
      if (!PRECACHE_RE.test(sw.code) || !VERSION_RE.test(sw.code)) {
        throw new Error('apex-sw: placeholders not found in service worker output')
      }
      // Replace with JS string literals: JSON.parse(<string>) for the manifest, plain string for version.
      sw.code = sw.code
        .replace(PRECACHE_RE, () => JSON.stringify(JSON.stringify(urls)))
        .replaceAll('__APEX_BUILD_VERSION__', version)
    },
  }
}
