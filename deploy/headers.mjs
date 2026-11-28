// Single source of truth for APEX security headers. Pure functions, no I/O.
// Used by scripts/generate-headers.mjs (vercel.json) and vite-plugins/apex-csp.ts (<meta> CSP).

/**
 * @typedef {{ connectSrc: string[]; loopbackConnectSrc?: string[]; permissions?: Record<string, string> }} DeployConfig
 */

const ORIGIN_RE = /^https:\/\/[a-z0-9.-]+(?::\d{1,5})?$/
const LOOPBACK_RE = /^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/

/**
 * Validate and normalize the connect allowlist. Throws on anything that is not an exact origin.
 * @param {DeployConfig} config
 * @returns {string[]}
 */
export function connectOrigins(config) {
  const out = []
  for (const origin of config.connectSrc ?? []) {
    if (!ORIGIN_RE.test(origin))
      throw new Error(`connectSrc entry is not an exact https origin: ${origin}`)
    out.push(origin)
  }
  for (const origin of config.loopbackConnectSrc ?? []) {
    if (!LOOPBACK_RE.test(origin))
      throw new Error(`loopbackConnectSrc entry is not a loopback origin: ${origin}`)
    out.push(origin)
  }
  return [...new Set(out)]
}

/**
 * @param {DeployConfig} config
 * @param {{ forMeta?: boolean }} [opts]
 */
export function buildCsp(config, opts = {}) {
  const connect = ["'self'", ...connectOrigins(config)].join(' ')
  const directives = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' blob:",
    "font-src 'self'",
    `connect-src ${connect}`,
    "worker-src 'self'",
    "manifest-src 'self'",
    "media-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ]
  // frame-ancestors and upgrade-insecure-requests are ignored (or invalid) in <meta> CSP.
  if (!opts.forMeta) directives.push("frame-ancestors 'none'", 'upgrade-insecure-requests')
  return directives.join('; ')
}

/** @param {DeployConfig} config */
export function buildPermissionsPolicy(config) {
  const allow = config.permissions ?? {}
  const features = [
    'accelerometer',
    'autoplay',
    'bluetooth',
    'browsing-topics',
    'camera',
    'display-capture',
    'geolocation',
    'gyroscope',
    'hid',
    'idle-detection',
    'magnetometer',
    'microphone',
    'midi',
    'payment',
    'publickey-credentials-get',
    'screen-wake-lock',
    'serial',
    'usb',
    'xr-spatial-tracking',
  ]
  const defaults = { 'screen-wake-lock': '(self)' }
  return features.map((f) => `${f}=${allow[f] ?? defaults[f] ?? '()'}`).join(', ')
}

/** @param {DeployConfig} config */
export function buildVercelConfig(config) {
  const securityHeaders = [
    { key: 'Content-Security-Policy', value: buildCsp(config) },
    { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'Referrer-Policy', value: 'no-referrer' },
    { key: 'X-Frame-Options', value: 'DENY' },
    { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
    { key: 'Cross-Origin-Resource-Policy', value: 'same-origin' },
    { key: 'Permissions-Policy', value: buildPermissionsPolicy(config) },
  ]
  return {
    $schema: 'https://openapi.vercel.sh/vercel.json',
    framework: 'vite',
    installCommand: 'npx -y npm@11.6.2 ci',
    buildCommand: 'npm run build',
    outputDirectory: 'dist',
    cleanUrls: false,
    trailingSlash: false,
    rewrites: [
      {
        source: '/((?!assets/|icons/|sw\\.js|manifest\\.webmanifest|robots\\.txt).*)',
        destination: '/index.html',
      },
    ],
    headers: [
      { source: '/(.*)', headers: securityHeaders },
      {
        source: '/assets/(.*)',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
      },
      {
        source: '/sw.js',
        headers: [
          { key: 'Cache-Control', value: 'no-cache' },
          { key: 'Service-Worker-Allowed', value: '/' },
        ],
      },
      { source: '/index.html', headers: [{ key: 'Cache-Control', value: 'no-cache' }] },
      {
        source: '/manifest.webmanifest',
        headers: [
          { key: 'Content-Type', value: 'application/manifest+json' },
          { key: 'Cache-Control', value: 'no-cache' },
        ],
      },
    ],
  }
}
