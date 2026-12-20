/**
 * THE RANGE STORE: the byte ranges a page read, kept in the origin's storage (the browser's Cache
 * API) while their server says they are fresh, so that a second visit reads them from there.
 *
 * A ranged read goes past the browser's HTTP cache (`checked.ts`, `RANGED_CACHE`): Chrome locks a
 * cache entry per address, so the ranges of one file asked together would go one at a time. The
 * store keeps each range under a key of its own instead, and no key waits on another. It keeps only
 * what the server marks fresh — `max-age` past the answer's age, or `immutable` — and only until
 * then: an answer of `no-cache`, `no-store` or no lifetime is never kept, and a range whose
 * lifetime ran out is read again from the network.
 *
 * It is bounded: past `RANGE_STORE_BYTES` or `RANGE_STORE_ENTRIES`, the oldest ranges written go,
 * and the ranges out of date go as they are met. A page sees every range the origin holds once,
 * at its first read through the store (`list`), so the bound holds across visits. It never fails a
 * read: a store that refuses (no storage, a full disk, a private window) keeps nothing.
 */

/** The name of the origin's cache the ranges are kept in; another version is another cache. */
export const RANGE_STORE_NAME = 'trillion3d-ranges-1'
/** The bytes the store keeps at most. */
export const RANGE_STORE_BYTES = 256 * 1024 * 1024
/** The ranges the store keeps at most. */
export const RANGE_STORE_ENTRIES = 16_384
/** How long an `immutable` answer with no `max-age` is kept: a year, as HTTP caches take it. */
const IMMUTABLE_MS = 365 * 24 * 3600 * 1000
/** The header of a kept range that says until when it is fresh, in ms since the epoch. */
const EXPIRES = 'x-trillion3d-expires'
/** The header of a kept range that says its bytes. */
const BYTES = 'x-trillion3d-bytes'
/** What a trim leaves of each bound, so that a store at its bound does not trim at every write. */
const TRIMMED = 0.75

/** How long the answer of `headers` stays fresh from now, in ms: 0 where it must not be kept. */
export function freshness(headers: Headers) {
  const directives = (headers.get('cache-control') ?? '')
    .toLowerCase()
    .split(',')
    .map((part) => part.trim())
  if (directives.some((d) => d === 'no-store' || d === 'no-cache' || d.startsWith('no-cache=')))
    return 0
  const maxAge = directives.find((d) => d.startsWith('max-age='))
  const age = Number(headers.get('age') ?? 0) || 0
  if (maxAge !== undefined) return Math.max(0, (Number(maxAge.slice(8)) || 0) - age) * 1000
  return directives.includes('immutable') ? IMMUTABLE_MS : 0
}

/** The key range `[offset, offset + length)` of the file at `url` is kept under: an address of its
 *  own, never asked of the network. */
export const rangeKey = (url: string, offset: number, length: number) =>
  `${url}${url.includes('?') ? '&' : '?'}trillion3d-range=${offset}-${length}`

/** The ranges a page keeps and reads back. */
export interface RangeStore {
  /** Bytes `[offset, offset + length)` of the file at `url`, kept and still fresh; none else. */
  read(url: string, offset: number, length: number): Promise<ArrayBuffer | undefined>
  /** Keeps `bytes`, range `[offset, offset + length)` of the file at `url`, where the `headers` of
   *  their answer mark them fresh; a copy, taken now. */
  keep(url: string, offset: number, length: number, bytes: ArrayBuffer, headers: Headers): void
}

/** A kept range as the page knows it: its bytes and until when it is fresh. */
type Kept = { bytes: number; expires: number }

/**
 * The range store over `storage`, bounded by `limits`, its clock `now`. Its index is the page's:
 * the ranges it wrote, and those the origin held, listed at its first read (`list`); a range
 * written meanwhile by another page of the origin is met as its key is read.
 */
export function cacheRangeStore(
  storage: CacheStorage,
  limits = { bytes: RANGE_STORE_BYTES, entries: RANGE_STORE_ENTRIES },
  now = () => Date.now(),
): RangeStore {
  let opened: Promise<Cache> | undefined
  const open = () => (opened ??= storage.open(RANGE_STORE_NAME))
  /** The writes and drops, in the order asked: a range dropped as it is written goes after it. */
  let writes: Promise<unknown> = Promise.resolve()
  const write = (change: (cache: Cache) => Promise<unknown>) =>
    (writes = writes
      .then(open)
      .then(change)
      .catch(() => {}))
  /** Every range known, in the order written: the oldest first. */
  const index = new Map<string, Kept>()
  let total = 0,
    listed = false
  let listing: Promise<void> | undefined
  const forget = (key: string) => {
    const kept = index.get(key)
    if (!kept) return
    index.delete(key)
    total -= kept.bytes
  }
  const drop = (key: string) => {
    forget(key)
    void write((cache) => cache.delete(key))
  }
  /** The ranges out of date dropped; then the oldest, till both bounds hold with room to spare. */
  const trim = () => {
    if (total <= limits.bytes && index.size <= limits.entries) return
    const at = now()
    for (const [key, kept] of index) if (kept.expires <= at) drop(key)
    for (const key of index.keys()) {
      if (total <= limits.bytes * TRIMMED && index.size <= limits.entries * TRIMMED) break
      drop(key)
    }
  }
  /** The ranges the origin holds, listed once: each out of date dropped, the others known. */
  const list = () =>
    (listing ??= (async () => {
      const cache = await open()
      const at = now()
      for (const request of await cache.keys()) {
        if (index.has(request.url)) continue
        const response = await cache.match(request)
        const expires = Number(response?.headers.get(EXPIRES))
        const bytes = Number(response?.headers.get(BYTES))
        if (!response || !(expires > at) || !(bytes >= 0)) {
          void write(() => cache.delete(request))
          continue
        }
        index.set(request.url, { bytes, expires })
        total += bytes
      }
      listed = true
      trim()
    })().catch(() => {}))
  return {
    async read(url, offset, length) {
      const key = rangeKey(url, offset, length)
      if (listed && !index.has(key)) return undefined
      void list()
      try {
        const response = await (await open()).match(key)
        if (!response) return void forget(key)
        if (!(Number(response.headers.get(EXPIRES)) > now())) return void drop(key)
        const bytes = await response.arrayBuffer()
        return bytes.byteLength === length ? bytes : void drop(key)
      } catch {
        return undefined
      }
    },
    keep(url, offset, length, bytes, headers) {
      const fresh = freshness(headers)
      if (fresh <= 0 || bytes.byteLength !== length || length > limits.bytes * TRIMMED) return
      const key = rangeKey(url, offset, length),
        expires = now() + fresh
      // Copied here, as the answer is made: the asker keeps `bytes`.
      const response = new Response(bytes, {
        headers: { [EXPIRES]: String(expires), [BYTES]: String(length) },
      })
      forget(key)
      index.set(key, { bytes: length, expires })
      total += length
      trim()
      void write((cache) => cache.put(key, response).catch(() => forget(key)))
    },
  }
}

/** The page's one range store: over the origin's Cache API where the thread has one (a secure
 *  origin), none else. */
let pageStore: RangeStore | null | undefined

/** The stores of ranges. */
export const rangeStores = {
  /** This thread's store over the origin's storage, or none where it has none. */
  page(): RangeStore | undefined {
    if (pageStore === undefined) {
      const storage = (globalThis as { caches?: CacheStorage }).caches
      pageStore = storage && globalThis.isSecureContext !== false ? cacheRangeStore(storage) : null
    }
    return pageStore ?? undefined
  },
}
