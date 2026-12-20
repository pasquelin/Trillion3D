/**
 * THE RANGE STORE: the byte ranges a page read, kept in the origin's storage (the browser's Cache
 * API) while their server says they are fresh, so that a second visit reads them from there.
 *
 * A ranged read goes past the browser's HTTP cache (`checked.ts`, `RANGED_CACHE`): Chrome locks a
 * cache entry per address, so the ranges of one file asked together would go one at a time. The
 * store keeps each range under a key of its own instead, and no key waits on another: only the
 * writes of one key go in order.
 *
 * It keeps only what the server marks fresh — a `max-age` past the answer's age — and only until
 * then: an answer of `no-cache`, `no-store` or no `max-age` is never kept, nor one whose age is
 * unknown (another origin's that hides its `Age`) unless it is `immutable`. Each range is kept with
 * its file's validator (`ETag`, else `Last-Modified`); a range with none is kept only `immutable`.
 * Once the network answers a file with another validator — the file published again at the same
 * address —, its ranges kept under the old one are dropped and read again.
 *
 * It is bounded: past `RANGE_STORE_BYTES` or `RANGE_STORE_ENTRIES`, the oldest ranges written go,
 * and the ranges out of date go as they are met. What it holds is listed in one entry of its own,
 * the index (`INDEX_KEY`), read once at its first use, so a return visit costs one read before its
 * ranges. The index is written a second after a change and as the page is hidden or left; a range
 * no index names is dropped `RANGE_STORE_SWEEP_MS` after the first use, the index read again just
 * before, so that what another page or the page before a reload wrote meanwhile is named by then.
 * The writes waiting their turn hold at most
 * `RANGE_STORE_PENDING_BYTES`: past it, a range is not kept. Several pages of one origin each keep
 * their own index and merge the others' into it as they write it; a range another page writes once
 * this one read the index is not read here. It never fails a read: a store that refuses (no
 * storage, a full disk, a private window) keeps nothing.
 */

/** The name of the origin's cache the ranges are kept in; another version is another cache. */
export const RANGE_STORE_NAME = 'trillion3d-ranges-2'
/** The bytes the store keeps at most. */
export const RANGE_STORE_BYTES = 256 * 1024 * 1024
/** The ranges the store keeps at most. */
export const RANGE_STORE_ENTRIES = 16_384
/** The bytes of the ranges written and not yet landed, at most: a load faster than the disk keeps
 *  no more copies than these. */
export const RANGE_STORE_PENDING_BYTES = 32 * 1024 * 1024
/** The key of the index: an address of its own, never asked of the network. */
const INDEX_KEY = 'https://trillion3d.invalid/range-store-index'
/** The version of the index's layout. */
const INDEX_VERSION = 1
/** What a trim leaves of each bound, so that a store at its bound does not trim at every write. */
const TRIMMED = 0.75
/** How long the index waits after a change before it is written: the changes of a burst once. */
const SAVE_MS = 1000
/** How long after its first use the store drops the ranges no index names: time for every page of
 *  the origin to write its index. */
export const RANGE_STORE_SWEEP_MS = 30_000

/** The directives of the `Cache-Control` of `headers`, lower case. */
const directivesOf = (headers: Headers) =>
  (headers.get('cache-control') ?? '')
    .toLowerCase()
    .split(',')
    .map((part) => part.trim())

/** Whether the answer of `headers` is `immutable`, with a `max-age` its lifetime. */
const immutableOf = (headers: Headers) => directivesOf(headers).includes('immutable')

/** How long the answer of `headers` stays fresh from now, in ms: its `max-age` past its `Age`; 0
 *  where it must not be kept. `ageKnown` false — another origin's answer, which may hide its `Age`
 *  —, a missing `Age` is unknown, and only an `immutable` answer is kept. */
export function freshness(headers: Headers, ageKnown = true) {
  const directives = directivesOf(headers)
  if (directives.some((d) => d === 'no-store' || d === 'no-cache' || d.startsWith('no-cache=')))
    return 0
  const maxAge = directives.find((d) => d.startsWith('max-age='))
  if (maxAge === undefined) return 0
  const age = headers.get('age')
  if (age === null && !ageKnown && !directives.includes('immutable')) return 0
  return Math.max(0, (Number(maxAge.slice(8)) || 0) - (Number(age) || 0)) * 1000
}

/** The validator of a file the answer of `headers` names: its `ETag`, else its `Last-Modified`. */
const validatorOf = (headers: Headers) => headers.get('etag') ?? headers.get('last-modified')

/** The key range `[offset, offset + length)` of the file at `url` is kept under: an address of its
 *  own, never asked of the network, the same string in the index and in the cache. */
export function rangeKey(url: string, offset: number, length: number) {
  const address = new URL(url)
  address.hash = ''
  address.searchParams.append('trillion3d-range', `${offset}-${length}`)
  return address.href
}

/** What a range's answer tells the store: its headers, and whether it came from another origin. */
export type RangeAnswer = { readonly headers: Headers; readonly crossOrigin: boolean }

/** The ranges a page keeps and reads back. */
export interface RangeStore {
  /** Bytes `[offset, offset + length)` of the file at `url`, kept and still fresh; none else. */
  read(url: string, offset: number, length: number): Promise<ArrayBuffer | undefined>
  /** Keeps `bytes`, range `[offset, offset + length)` of the file at `url`, where their `answer`
   *  marks them fresh and the writes waiting leave room; a copy, taken now. */
  keep(url: string, offset: number, length: number, bytes: ArrayBuffer, answer: RangeAnswer): void
  /** Writes the index now: as the page is hidden or left. */
  flush(): Promise<unknown>
  /** Settled once every write asked so far landed and the index is written. */
  idle(): Promise<void>
}

/** A kept range: its file, where it starts, its bytes, until when it is fresh, when it was
 *  written, its file's validator. */
type Kept = {
  url: string
  offset: number
  length: number
  expires: number
  written: number
  validator: string | null
}

/** The index as written: the files, and each range with its file's rank among them. */
type IndexFile = {
  version: number
  urls: string[]
  ranges: [number, number, number, number, number, string | null][]
}

/** The ranges `file` lists, those it can be read as; none else. */
function readIndex(file: unknown): Kept[] {
  const index = file as Partial<IndexFile> | null
  if (
    index?.version !== INDEX_VERSION ||
    !Array.isArray(index.urls) ||
    !Array.isArray(index.ranges)
  )
    return []
  const kept: Kept[] = []
  for (const [at, offset, length, expires, written, validator] of index.ranges) {
    const url = index.urls[at]
    if (typeof url !== 'string' || !(length >= 0) || !(expires > 0)) continue
    kept.push({ url, offset, length, expires, written, validator })
  }
  return kept
}

/** `kept` as the index writes it. */
function indexFile(kept: Iterable<Kept>): IndexFile {
  const urls: string[] = [],
    ranks = new Map<string, number>()
  const ranges: IndexFile['ranges'] = []
  for (const { url, offset, length, expires, written, validator } of kept) {
    let at = ranks.get(url)
    if (at === undefined) ranks.set(url, (at = urls.push(url) - 1))
    ranges.push([at, offset, length, expires, written, validator])
  }
  return { version: INDEX_VERSION, urls, ranges }
}

/** The bounds of a store: the bytes and the ranges it keeps, the bytes its writes hold, and how
 *  long after its first use it drops the ranges no index names. */
export type RangeStoreLimits = { bytes: number; entries: number; pending: number; sweep: number }

/** The range store over `storage`, bounded by `limits`, its clock `now`. */
export function cacheRangeStore(
  storage: CacheStorage,
  limits: RangeStoreLimits = {
    bytes: RANGE_STORE_BYTES,
    entries: RANGE_STORE_ENTRIES,
    pending: RANGE_STORE_PENDING_BYTES,
    sweep: RANGE_STORE_SWEEP_MS,
  },
  now = () => Date.now(),
): RangeStore {
  let opened: Promise<Cache> | undefined
  const open = () => (opened ??= storage.open(RANGE_STORE_NAME))
  /** Every range known, by key, the oldest written first. */
  let index = new Map<string, Kept>()
  let total = 0
  /** The keys this page dropped: an index another page wrote does not bring them back. */
  const dropped = new Set<string>()
  /** The validator the network answered each file with on this visit. */
  const seen = new Map<string, string>()
  /** The writes of each key, in the order asked: the last, till it lands. */
  const chains = new Map<string, Promise<unknown>>()
  /** The bytes of the ranges written and not yet landed. */
  let pending = 0
  let loading: Promise<void> | undefined
  let sweeping: Promise<void> | undefined
  let saving: Promise<unknown> = Promise.resolve()
  let timer: ReturnType<typeof setTimeout> | undefined
  /** `change` of `key` once the writes of that key asked before it landed. */
  const write = (key: string, change: (cache: Cache) => Promise<unknown>) => {
    const done = (chains.get(key) ?? Promise.resolve())
      .then(open)
      .then(change)
      .catch(() => {})
    chains.set(key, done)
    void done.then(() => {
      if (chains.get(key) === done) chains.delete(key)
    })
    return done
  }
  const forget = (key: string) => {
    const kept = index.get(key)
    if (!kept) return
    index.delete(key)
    total -= kept.length
    save()
  }
  const drop = (key: string) => {
    forget(key)
    dropped.add(key)
    void write(key, (cache) => cache.delete(key))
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
  /** The ranges `listed` names joined to those known, none this page dropped nor out of date, the
   *  whole in the order written; a key dropped that `listed` no longer names forgotten. */
  const merge = (listed: Kept[]) => {
    const at = now()
    let added = false
    const named = new Set<string>()
    for (const kept of listed) {
      const key = rangeKey(kept.url, kept.offset, kept.length)
      named.add(key)
      if (index.has(key) || dropped.has(key)) continue
      if (kept.expires <= at) {
        drop(key)
        continue
      }
      index.set(key, kept)
      total += kept.length
      added = true
    }
    if (added) index = new Map([...index].sort(([, a], [, b]) => a.written - b.written))
    for (const key of dropped) if (!named.has(key)) dropped.delete(key)
    trim()
  }
  /** The index the origin holds merged into the one known. */
  const mergeStored = async (cache: Cache) => {
    const stored = await cache.match(INDEX_KEY)
    merge(readIndex(stored ? await stored.json() : null))
  }
  /** The index the origin holds, read again, then every range it and this page's index do not
   *  name dropped. */
  const sweep = async () => {
    const cache = await open()
    await mergeStored(cache)
    for (const request of await cache.keys())
      if (request.url !== INDEX_KEY && !index.has(request.url) && !chains.has(request.url))
        void write(request.url, (held) => held.delete(request))
  }
  /** The index the origin holds, read once; the sweep (`sweep`) later, in the background. */
  const load = () =>
    (loading ??= (async () => {
      await mergeStored(await open())
      sweeping = new Promise<void>((resolve) => setTimeout(resolve, limits.sweep))
        .then(sweep)
        .catch(() => {})
    })().catch(() => {}))
  /** The index written, the others' merged into it first. */
  const flush = () => {
    clearTimeout(timer)
    timer = undefined
    saving = saving.then(async () => {
      const cache = await open()
      await mergeStored(cache)
      await cache.put(INDEX_KEY, new Response(JSON.stringify(indexFile(index.values()))))
    })
    saving = saving.catch(() => {})
    return saving
  }
  /** The index written once the changes of this burst are in. */
  const save = () => {
    if (timer === undefined) timer = setTimeout(() => void flush(), SAVE_MS)
  }
  /** The validator the network answered `url` with: its ranges kept under another one dropped. */
  const answered = (url: string, validator: string) => {
    if (seen.get(url) === validator) return
    seen.set(url, validator)
    for (const [key, kept] of index) if (kept.url === url && kept.validator !== validator) drop(key)
  }
  return {
    async read(url, offset, length) {
      await load()
      const key = rangeKey(url, offset, length)
      const kept = index.get(key)
      if (!kept) return undefined
      const validator = seen.get(url)
      if (kept.expires <= now() || (validator !== undefined && validator !== kept.validator))
        return void drop(key)
      try {
        const response = await (await open()).match(key)
        if (!response) return void (chains.has(key) || drop(key))
        const bytes = await response.arrayBuffer()
        return bytes.byteLength === length ? bytes : void drop(key)
      } catch {
        return undefined
      }
    },
    keep(url, offset, length, bytes, { headers, crossOrigin }) {
      const validator = validatorOf(headers)
      if (validator !== null) answered(url, validator)
      const fresh = freshness(headers, !crossOrigin)
      if (fresh <= 0 || (validator === null && !immutableOf(headers))) return
      if (bytes.byteLength !== length || length > limits.bytes * TRIMMED) return
      if (pending + length > limits.pending) return
      const key = rangeKey(url, offset, length),
        at = now()
      // Copied here, as the answer is made: the asker keeps `bytes`.
      const response = new Response(bytes)
      pending += length
      forget(key)
      dropped.delete(key)
      index.set(key, { url, offset, length, expires: at + fresh, written: at, validator })
      total += length
      trim()
      save()
      void write(key, async (cache) => {
        try {
          await cache.put(key, response)
        } catch {
          if (index.get(key)?.written === at) drop(key)
        }
      }).then(() => (pending -= length))
    },
    flush,
    async idle() {
      await sweeping
      do {
        while (chains.size) await Promise.all(chains.values())
        if (timer !== undefined) await flush()
        await saving
      } while (chains.size || timer !== undefined)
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
      // The index written as the page is hidden or left: the next page names what this one kept.
      const page = globalThis as {
        addEventListener?: (type: string, listener: () => void) => void
        document?: { visibilityState: string }
      }
      const store = pageStore
      if (store && page.document && page.addEventListener) {
        page.addEventListener('pagehide', () => void store.flush())
        page.addEventListener('visibilitychange', () => {
          if (page.document?.visibilityState === 'hidden') void store.flush()
        })
      }
    }
    return pageStore ?? undefined
  },
}
