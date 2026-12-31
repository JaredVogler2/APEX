/// <reference lib="webworker" />
/**
 * APEX service worker: app-shell precache only.
 * - Precaches the exact build output (manifest injected at build time).
 * - Navigation requests are answered with the cached app shell (offline-first).
 * - Hashed assets are cache-first. Nothing else is cached.
 * - Never intercepts non-GET or cross-origin requests, so AI provider/gateway traffic and any
 *   credential-bearing request bypass the worker entirely and are never stored.
 * - Waits for explicit update acceptance from the app when a workout is paused or no workout is running.
 */
import { fillCache } from './fillCache'

declare const self: ServiceWorkerGlobalScope

// Placeholders are replaced at build time by vite-plugins/apex-sw.ts with JSON string literals.
const MANIFEST: readonly string[] = JSON.parse('__APEX_PRECACHE_MANIFEST__') as string[]
const VERSION: string = '__APEX_BUILD_VERSION__'
const CACHE = `apex-shell-${VERSION}`
const SHELL = '/'

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE)
      await fillCache(cache, MANIFEST, (u) => fetch(new Request(u, { cache: 'reload' })), (ms) => new Promise((done) => setTimeout(done, ms)))
    })(),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys()
      await Promise.all(
        keys.filter((k) => k.startsWith('apex-shell-') && k !== CACHE).map((k) => caches.delete(k)),
      )
      await self.clients.claim()
    })(),
  )
})

self.addEventListener('message', (event) => {
  const data = event.data as { type?: string } | null
  if (data?.type === 'SKIP_WAITING') void self.skipWaiting()
  if (data?.type === 'CLAIM') event.waitUntil(self.clients.claim())
  if (data?.type === 'GET_VERSION') event.ports[0]?.postMessage({ version: VERSION })
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return
  if (req.mode === 'navigate' && url.pathname !== '/apex-workout.pdf') {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE)
        const cached = await cache.match(SHELL)
        if (cached) return cached
        return fetch(req)
      })(),
    )
    return
  }
  if (!MANIFEST.includes(url.pathname)) return
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE)
      const hit = await cache.match(url.pathname)
      return hit ?? fetch(req)
    })(),
  )
})
