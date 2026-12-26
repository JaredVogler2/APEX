/** The parts of a Cache this needs, so it can be tested without a browser. */
export interface FileCache {
  keys(): Promise<readonly { url: string }[]>
  put(url: string, res: Response): Promise<void>
}

const AT_ONCE = 6
const RETRY_AFTER_MS = [500, 2000]

/**
 * Fills the offline copy a few files at a time and keeps what has arrived. A dropped connection costs
 * one file instead of the whole copy, and the next try downloads only what is missing. Throws when
 * something is still missing at the end, so an incomplete copy is never put to use.
 */
export async function fillCache(
  cache: FileCache,
  urls: readonly string[],
  load: (url: string) => Promise<Response>,
  wait: (ms: number) => Promise<void>,
): Promise<void> {
  const have = new Set((await cache.keys()).map((r) => new URL(r.url).pathname))
  const queue = urls.filter((u) => !have.has(u))
  const failed: string[] = []
  async function add(url: string) {
    for (let attempt = 0; ; attempt++) {
      try {
        const res = await load(url)
        if (!res.ok) throw new Error(`${res.status}`)
        return await cache.put(url, res)
      } catch {
        const ms = RETRY_AFTER_MS[attempt]
        if (ms === undefined) return void failed.push(url)
        await wait(ms)
      }
    }
  }
  const lane = async () => {
    for (let url = queue.shift(); url !== undefined; url = queue.shift()) await add(url)
  }
  await Promise.all(Array.from({ length: AT_ONCE }, lane))
  if (failed.length) throw new Error(`Offline copy incomplete: ${failed.length} of ${urls.length} files missing`)
}
