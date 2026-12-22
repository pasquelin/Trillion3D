// What the range store's tests (`rangeStore.test.ts`, `rangeStoreIndex.test.ts`) read: a file, the
// store's bounds, an origin's Cache API held in memory, a server's answer and bytes to keep.
import type { RangeAnswer, RangeStoreLimits } from './rangeStore.ts'

export const FILE = 'http://cache/world.bin'
export const LIMITS: RangeStoreLimits = {
  bytes: 1 << 20,
  entries: 1000,
  pending: 1 << 20,
  sweep: 0,
}

/** An origin's Cache API held in memory: its entries by key, the reads it answered, and its puts
 *  held while `hold` is set. */
export function memoryStorage() {
  const entries = new Map<string, { body: ArrayBuffer; headers: Headers }>()
  const reads: string[] = []
  const held: (() => void)[] = []
  const state = { hold: false, listing: false }
  const keyOf = (request: RequestInfo | URL) =>
    typeof request === 'string' ? request : request instanceof URL ? request.href : request.url
  const cache = {
    async match(request: RequestInfo | URL) {
      reads.push(keyOf(request))
      const kept = entries.get(keyOf(request))
      return kept && new Response(kept.body.slice(0), { headers: kept.headers })
    },
    async put(request: RequestInfo | URL, response: Response) {
      if (state.hold) await new Promise<void>((resolve) => held.push(resolve))
      const key = keyOf(request)
      const body = await response.arrayBuffer()
      entries.delete(key)
      entries.set(key, { body, headers: response.headers })
    },
    async delete(request: RequestInfo | URL) {
      return entries.delete(keyOf(request))
    },
    async keys() {
      while (state.listing) await new Promise((resolve) => setTimeout(resolve, 1))
      return [...entries.keys()].map((key) => new Request(key))
    },
  }
  const release = () => {
    state.hold = false
    for (const resolve of held.splice(0)) resolve()
  }
  return {
    storage: { open: async () => cache } as unknown as CacheStorage,
    entries,
    reads,
    state,
    release,
    /** The range keys held, the index left out. */
    ranges: () => [...entries.keys()].filter((key) => key.includes('trillion3d-range')),
  }
}

export const answer = (control: string, more: Record<string, string> = {}): RangeAnswer => ({
  headers: new Headers({ 'cache-control': control, etag: '"v1"', ...more }),
  crossOrigin: false,
})
export const fresh = answer('max-age=600')
export const bytesOf = (n: number, fill = 0) => new Uint8Array(n).fill(fill).buffer
