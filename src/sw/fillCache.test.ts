import { describe, expect, it } from 'vitest'
import { fillCache, type FileCache } from './fillCache'

class MemoryCache implements FileCache {
  files = new Map<string, Response>()
  keys = async () => [...this.files.keys()].map((u) => ({ url: `https://apex.test${u}` }))
  put = async (url: string, res: Response) => void this.files.set(url, res)
}
const urls = ['/', ...Array.from({ length: 30 }, (_, i) => `/assets/${i}.js`)]
const ok = () => new Response('x')
const now = async () => {}

describe('the offline copy', () => {
  it('holds every file, and downloads each once', async () => {
    const cache = new MemoryCache()
    const asked: string[] = []
    await fillCache(cache, urls, async (u) => (asked.push(u), ok()), now)
    expect([...cache.files.keys()].sort()).toEqual([...urls].sort())
    expect(asked.sort()).toEqual([...urls].sort())
  })

  it('tries a dropped file again, with a pause', async () => {
    const cache = new MemoryCache()
    const waits: number[] = []
    let drops = 2
    await fillCache(cache, urls, async (u) => { if (u === '/' && drops-- > 0) throw new TypeError('network'); return ok() }, async (ms) => void waits.push(ms))
    expect(cache.files.size).toBe(urls.length)
    expect(waits).toEqual([500, 2000])
  })

  it('is not put to use while something is missing, and the next try only gets the rest', async () => {
    const cache = new MemoryCache()
    const broken = new Set(['/assets/3.js', '/assets/20.js'])
    await expect(fillCache(cache, urls, async (u) => (broken.has(u) ? new Response('', { status: 503 }) : ok()), now)).rejects.toThrow('2 of 31 files missing')
    expect(cache.files.size).toBe(urls.length - 2)
    const asked: string[] = []
    await fillCache(cache, urls, async (u) => (asked.push(u), ok()), now)
    expect(asked.sort()).toEqual([...broken].sort())
    expect(cache.files.size).toBe(urls.length)
  })
})
