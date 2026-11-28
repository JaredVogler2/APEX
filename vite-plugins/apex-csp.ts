import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Plugin } from 'vite'
import { buildCsp, connectOrigins, type DeployConfig } from '../deploy/headers.mjs'

/** Reads deploy/csp.json once. */
export function readDeployConfig(root: string): DeployConfig {
  return JSON.parse(readFileSync(join(root, 'deploy/csp.json'), 'utf8')) as DeployConfig
}

/**
 * Injects the production CSP as the first <meta> in <head> (defense in depth; the hosting header
 * is primary) and exposes the connect allowlist to the app. Dev server is left without CSP because
 * HMR requires inline modules and websockets.
 */
export function apexCsp(root: string): Plugin {
  const config = readDeployConfig(root)
  const origins = connectOrigins(config)
  let isBuild = false
  return {
    name: 'apex-csp',
    config(_, env) {
      isBuild = env.command === 'build'
      return { define: { __APEX_CONNECT_ALLOWLIST__: JSON.stringify(origins) } }
    },
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        if (!isBuild) return html
        const meta = `<meta http-equiv="Content-Security-Policy" content="${buildCsp(config, { forMeta: true })}">`
        // After <meta charset> (which must come first), before any script or stylesheet.
        if (/<meta charset="UTF-8"\s*\/?>/i.test(html))
          return html.replace(/(<meta charset="UTF-8"\s*\/?>)/i, `$1\n    ${meta}`)
        return html.replace(/<head>/i, `<head>\n    ${meta}`)
      },
    },
  }
}
