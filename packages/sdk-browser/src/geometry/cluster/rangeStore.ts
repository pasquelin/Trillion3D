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
 * its file's validator (ETag, else Last-Modified); a range with none is kept only `immutable`.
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

/** The name of the origin's cache the ranges are kept in; another version is another cache.
 *  @internal */
export const RANGE_STORE_NAME = 'trillion3d-ranges-2'
/** The bytes the store keeps at most. */
const RANGE_STORE_BYTES = 256 * 1024 * 1024
/** The ranges the store keeps at most. */
const RANGE_STORE_ENTRIES = 16_384
/** The bytes of the ranges written and not yet landed, at most: a load faster than the disk keeps
 *  no more copies than these. */
const RANGE_STORE_PENDING_BYTES = 32 * 1024 * 1024
/** The key of the index: an address of its own, never asked of the network. @internal */
export const INDEX_KEY = 'https://trillion3d.invalid/range-store-index'
/** The version of the index's layout. */
const INDEX_VERSION = 1
/** What a trim leaves of each bound, so that a store at its bound does not trim at every write. */
const TRIMMED = 0.75
/** How long the index waits after a change before it is written: the changes of a burst once. */
const SAVE_MS = 1000
/** How long after its first use the store drops the ranges no index names: time for every page of
 *  the origin to write its index. */
const RANGE_STORE_SWEEP_MS = 30_000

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
 *  —, a missing `Age` is unknown, and only an `immutable` answer is kept.
 *  @internal */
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

/** The validator of a file the answer of `headers` names: its ETag, else its Last-Modified. */
const validatorOf = (headers: Headers) => headers.get('etag') ?? headers.get('last-modified')

/** The key range `[offset, offset + length)` of the file at `url` is kept under: an address of its
 *  own, never asked of the network, the same string in the index and in the cache.
 *  @internal */
export function rangeKey(url: string, offset: number, length: number) {
  const address = new URL(url)
  address.hash = ''
  address.searchParams.append('trillion3d-range', `${offset}-${length}`)
  return address.href
}

/** What a range's answer tells the store: its headers, and whether it came from another origin. */
export type RangeAnswer = {
  /** The answer's headers: how long its bytes stay fresh, and which version of the file they are. */
  readonly headers: Headers
  /** True when another origin answered: it may hide its `Age`. */
  readonly crossOrigin: boolean
}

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
 *  long after its first use it drops the ranges no index names.
 *  @internal */
export type RangeStoreLimits = { bytes: number; entries: number; pending: number; sweep: number }

/** The range store over `storage`, bounded by `limits`, its clock `now`.
 *  @internal */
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
  return new CacheRangeStore(storage, limits, now)
}

/** The range store over the origin's Cache API (`cacheRangeStore`). */
class CacheRangeStore implements RangeStore {
  private opened: Promise<Cache> | undefined
  /** Every range known, by key, the oldest written first. */
  private index = new Map<string, Kept>()
  private total = 0
  /** The keys this page dropped: an index another page wrote does not bring them back. */
  private readonly dropped = new Set<string>()
  /** The validator the network answered each file with on this visit. */
  private readonly seen = new Map<string, string>()
  /** The writes of each key, in the order asked: the last, till it lands. */
  private readonly chains = new Map<string, Promise<unknown>>()
  /** The bytes of the ranges written and not yet landed. */
  private pending = 0
  private loading: Promise<void> | undefined
  private sweeping: Promise<void> | undefined
  private saving: Promise<unknown> = Promise.resolve()
  private timer: ReturnType<typeof setTimeout> | undefined
  private readonly storage: CacheStorage
  private readonly limits: RangeStoreLimits
  private readonly now: () => number
  constructor(storage: CacheStorage, limits: RangeStoreLimits, now: () => number) {
    this.storage = storage
    this.limits = limits
    this.now = now
  }

  async read(url: string, offset: number, length: number) {
    await this.load()
    const key = rangeKey(url, offset, length)
    const kept = this.index.get(key)
    if (!kept) return undefined
    const validator = this.seen.get(url)
    if (kept.expires <= this.now() || (validator !== undefined && validator !== kept.validator))
      return void this.drop(key)
    try {
      const response = await (await this.open()).match(key)
      if (!response) return void (this.chains.has(key) || this.drop(key))
      const bytes = await response.arrayBuffer()
      return bytes.byteLength === length ? bytes : void this.drop(key)
    } catch {
      return undefined
    }
  }

  keep(url: string, offset: number, length: number, bytes: ArrayBuffer, answer: RangeAnswer) {
    const { headers, crossOrigin } = answer
    const validator = validatorOf(headers)
    if (validator !== null) this.answered(url, validator)
    const fresh = freshness(headers, !crossOrigin)
    if (fresh <= 0 || (validator === null && !immutableOf(headers))) return
    if (bytes.byteLength !== length || length > this.limits.bytes * TRIMMED) return
    if (this.pending + length > this.limits.pending) return
    const key = rangeKey(url, offset, length),
      at = this.now()
    // Copied here, as the answer is made: the asker keeps `bytes`.
    const response = new Response(bytes)
    this.pending += length
    this.forget(key)
    this.dropped.delete(key)
    this.index.set(key, { url, offset, length, expires: at + fresh, written: at, validator })
    this.total += length
    this.trim()
    this.save()
    void this.write(key, async (cache) => {
      try {
        await cache.put(key, response)
      } catch {
        if (this.index.get(key)?.written === at) this.drop(key)
      }
    }).then(() => (this.pending -= length))
  }

  /** The index written, the others' merged into it first. */
  flush() {
    clearTimeout(this.timer)
    this.timer = undefined
    this.saving = this.saving.then(async () => {
      const cache = await this.open()
      await this.mergeStored(cache)
      await cache.put(INDEX_KEY, new Response(JSON.stringify(indexFile(this.index.values()))))
    })
    this.saving = this.saving.catch(() => {})
    return this.saving
  }

  async idle() {
    await this.sweeping
    do {
      while (this.chains.size) await Promise.all(this.chains.values())
      if (this.timer !== undefined) await this.flush()
      await this.saving
    } while (this.chains.size || this.timer !== undefined)
  }

  private open() {
    return (this.opened ??= this.storage.open(RANGE_STORE_NAME))
  }

  /** `change` of `key` once the writes of that key asked before it landed. */
  private write(key: string, change: (cache: Cache) => Promise<unknown>) {
    const { chains } = this
    const done = (chains.get(key) ?? Promise.resolve())
      .then(() => this.open())
      .then(change)
      .catch(() => {})
    chains.set(key, done)
    void done.then(() => {
      if (chains.get(key) === done) chains.delete(key)
    })
    return done
  }

  private forget(key: string) {
    const kept = this.index.get(key)
    if (!kept) return
    this.index.delete(key)
    this.total -= kept.length
    this.save()
  }

  private drop(key: string) {
    this.forget(key)
    this.dropped.add(key)
    void this.write(key, (cache) => cache.delete(key))
  }

  /** The ranges out of date dropped; then the oldest, till both bounds hold with room to spare. */
  private trim() {
    const { limits } = this
    if (this.total <= limits.bytes && this.index.size <= limits.entries) return
    const at = this.now()
    for (const [key, kept] of this.index) if (kept.expires <= at) this.drop(key)
    for (const key of this.index.keys()) {
      if (this.total <= limits.bytes * TRIMMED && this.index.size <= limits.entries * TRIMMED) break
      this.drop(key)
    }
  }

  /** The ranges `listed` names joined to those known, none this page dropped nor out of date, the
   *  whole in the order written; a key dropped that `listed` no longer names forgotten. */
  private merge(listed: Kept[]) {
    const at = this.now()
    let added = false
    const named = new Set<string>()
    for (const kept of listed) {
      const key = rangeKey(kept.url, kept.offset, kept.length)
      named.add(key)
      if (this.index.has(key) || this.dropped.has(key)) continue
      if (kept.expires <= at) {
        this.drop(key)
        continue
      }
      this.index.set(key, kept)
      this.total += kept.length
      added = true
    }
    if (added) this.index = new Map([...this.index].sort(([, a], [, b]) => a.written - b.written))
    for (const key of this.dropped) if (!named.has(key)) this.dropped.delete(key)
    this.trim()
  }

  /** The index the origin holds merged into the one known. */
  private async mergeStored(cache: Cache) {
    const stored = await cache.match(INDEX_KEY)
    this.merge(readIndex(stored ? await stored.json() : null))
  }

  /** The index the origin holds, read again, then every range it and this page's index do not
   *  name dropped. */
  private async sweep() {
    const cache = await this.open()
    await this.mergeStored(cache)
    for (const request of await cache.keys())
      if (
        request.url !== INDEX_KEY &&
        !this.index.has(request.url) &&
        !this.chains.has(request.url)
      )
        void this.write(request.url, (held) => held.delete(request))
  }

  /** The index the origin holds, read once; the sweep (`sweep`) later, in the background. */
  private load() {
    return (this.loading ??= (async () => {
      await this.mergeStored(await this.open())
      this.sweeping = new Promise<void>((resolve) => setTimeout(resolve, this.limits.sweep))
        .then(() => this.sweep())
        .catch(() => {})
    })().catch(() => {}))
  }

  /** The index written once the changes of this burst are in. */
  private save() {
    if (this.timer === undefined) this.timer = setTimeout(() => void this.flush(), SAVE_MS)
  }

  /** The validator the network answered `url` with: its ranges kept under another one dropped. */
  private answered(url: string, validator: string) {
    if (this.seen.get(url) === validator) return
    this.seen.set(url, validator)
    for (const [key, kept] of this.index)
      if (kept.url === url && kept.validator !== validator) this.drop(key)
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
