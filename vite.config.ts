/// <reference types="vitest/config" />
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { apexCsp } from './vite-plugins/apex-csp.ts'
import { apexServiceWorker } from './vite-plugins/apex-sw.ts'
import pkg from './package.json' with { type: 'json' }
import { buildCsp, buildPermissionsPolicy } from './deploy/headers.mjs'
import { readDeployConfig } from './vite-plugins/apex-csp.ts'

const root = fileURLToPath(new URL('.', import.meta.url))
const deploy = readDeployConfig(root)

/** Same security headers as vercel.json, minus HSTS/upgrade-insecure-requests (plain-http localhost). */
const previewHeaders = {
  'Content-Security-Policy': buildCsp(deploy).replace('; upgrade-insecure-requests', ''),
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Permissions-Policy': buildPermissionsPolicy(deploy),
}

export default defineConfig({
  plugins: [react(), tailwindcss(), apexCsp(root), apexServiceWorker(root)],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    assetsInlineLimit: 0,
    modulePreload: { polyfill: false },
    chunkSizeWarningLimit: 900,
  },
  worker: { format: 'es' },
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true, headers: previewHeaders },
  test: {
    include: ['src/**/*.test.{ts,tsx}', 'gateway/**/*.test.ts', 'eval/**/*.test.ts'],
    environment: 'node',
    setupFiles: ['src/test/setup.ts'],
    restoreMocks: true,
    testTimeout: 20000,
  },
})
