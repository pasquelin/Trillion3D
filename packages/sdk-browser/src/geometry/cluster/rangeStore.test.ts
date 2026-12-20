// The range store (`rangeStore.ts`): a ranged read goes past the browser's HTTP cache, whose lock
// on one address sends the ranges of a file one at a time; the store keeps each range under a key
// of its own while its server marks it fresh, so a second visit reads it with no request (#1677).
// Bounded, the oldest written let go first; out of date or of another validator, read again; its
// writes bounded in bytes; its index one entry, read once; off, never read nor written.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import {
  cacheRangeStore,
  freshness,
  rangeKey,
  type RangeAnswer,
  type RangeStore,
  type RangeStoreLimits,
} from './rangeStore.ts'
import { createPageCache } from '../streaming/pageCache.ts'
import { byteMeter } from './byteMeter.ts'

const FILE = 'http://cache/world.bin'
const LIMITS: RangeStoreLimits = { bytes: 1 << 20, entries: 1000, pending: 1 << 20, sweep: 0 }

/** An origin's Cache API held in memory: its entries by key, the reads it answered, and its puts
 *  held while `hold` is set. */
function memoryStorage() {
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

const answer = (control: string, more: Record<string, string> = {}): RangeAnswer => ({
  headers: new Headers({ 'cache-control': control, etag: '"v1"', ...more }),
  crossOrigin: false,
})
const fresh = answer('max-age=600')
const bytesOf = (n: number, fill = 0) => new Uint8Array(n).fill(fill).buffer

test('a range is fresh for its max-age past its age; immutable needs a max-age; an unknown age keeps only an immutable one', () => {
  const h = (control: string, age?: string) =>
    new Headers({ 'cache-control': control, ...(age !== undefined && { age }) })
  assert.equal(freshness(h('public, max-age=600')), 600_000)
  assert.equal(freshness(h('max-age=600'), false), 0, 'another origin may hide its Age')
  assert.equal(freshness(h('max-age=600', '100'), false), 500_000, 'unless it shows it')
  assert.equal(freshness(h('max-age=600', '100')), 500_000)
  assert.equal(freshness(h('max-age=600', '900')), 0)
  assert.equal(freshness(h('immutable')), 0, 'immutable alone says no lifetime')
  assert.equal(freshness(h('max-age=60, immutable'), false), 60_000)
  for (const control of ['no-cache', 'no-store, max-age=600', 'max-age=600, no-cache', ''])
    assert.equal(freshness(h(control)), 0, control)
})

test('the key of a range is its address without its hash, the range named in its query', () => {
  assert.equal(rangeKey('http://a/b.bin', 0, 4), 'http://a/b.bin?trillion3d-range=0-4')
  assert.equal(rangeKey('http://a/b.bin?v=2#x', 8, 4), 'http://a/b.bin?v=2&trillion3d-range=8-4')
})

test('a range kept is read back under its own key while fresh; out of date, read again and dropped', async () => {
  const { storage, ranges } = memoryStorage()
  let clock = 1000
  const store = cacheRangeStore(storage, LIMITS, () => clock)
  store.keep(FILE, 8, 4, new Uint8Array([1, 2, 3, 4]).buffer, answer('max-age=10'))
  store.keep(FILE, 0, 4, bytesOf(4), answer('no-cache'))
  await store.idle()
  assert.deepEqual(ranges(), [rangeKey(FILE, 8, 4)], 'the fresh one alone')
  assert.deepEqual([...new Uint8Array((await store.read(FILE, 8, 4))!)], [1, 2, 3, 4])
  assert.equal(await store.read(FILE, 0, 4), undefined)
  assert.equal(await store.read(FILE, 8, 3), undefined, 'another range is another key')
  clock += 10_000
  assert.equal(await store.read(FILE, 8, 4), undefined, 'out of date')
  await store.idle()
  assert.deepEqual(ranges(), [], 'and dropped')
})

test('a range with no validator is kept only immutable; one of another validator is dropped as the file answers with it', async () => {
  const { storage, ranges } = memoryStorage()
  const store = cacheRangeStore(storage, LIMITS)
  const bare = (control: string): RangeAnswer => ({
    headers: new Headers({ 'cache-control': control }),
    crossOrigin: false,
  })
  store.keep(FILE, 0, 4, bytesOf(4), bare('max-age=600'))
  store.keep(FILE, 4, 4, bytesOf(4), bare('max-age=600, immutable'))
  await store.idle()
  assert.deepEqual(ranges(), [rangeKey(FILE, 4, 4)])
  store.keep(FILE, 8, 4, bytesOf(4), fresh)
  store.keep(FILE, 12, 4, bytesOf(4), answer('max-age=600', { etag: '"v2"' }))
  await store.idle()
  assert.equal(await store.read(FILE, 8, 4), undefined, 'the file published again')
  assert.ok(await store.read(FILE, 12, 4))
})

test('the store is bounded: past its bytes or its count, the oldest ranges go first', async () => {
  const { storage, ranges } = memoryStorage()
  const store = cacheRangeStore(storage, { bytes: 100, entries: 8, pending: 1000, sweep: 0 })
  for (let k = 0; k < 12; k++) store.keep(FILE, k * 10, 10, bytesOf(10, k), fresh)
  await store.idle()
  const kept = ranges()
  assert.ok(kept.length <= 8 && kept.length * 10 <= 100, `${kept.length} ranges kept`)
  assert.ok(kept.includes(rangeKey(FILE, 110, 10)), 'the newest stays')
  assert.ok(!kept.includes(rangeKey(FILE, 0, 10)), 'the oldest went')
})

test('the writes waiting hold a bounded number of bytes: past it, a range is not kept', async () => {
  const memory = memoryStorage()
  memory.state.hold = true
  const store = cacheRangeStore(memory.storage, {
    bytes: 1000,
    entries: 100,
    pending: 30,
    sweep: 0,
  })
  for (let k = 0; k < 10; k++) store.keep(FILE, k * 10, 10, bytesOf(10), fresh)
  await new Promise((resolve) => setTimeout(resolve, 0))
  memory.release()
  await store.idle()
  assert.equal(memory.ranges().length, 3, 'three of ten bytes each, the bound thirty')
  store.keep(FILE, 200, 10, bytesOf(10), fresh)
  await store.idle()
  assert.equal(memory.ranges().length, 4, 'landed, they leave room again')
})

test('the next visit reads the index once, the oldest written trimmed first, a range counted once', async () => {
  const memory = memoryStorage()
  let clock = 0
  const first = cacheRangeStore(memory.storage, LIMITS, () => clock)
  first.keep(FILE, 0, 4, bytesOf(4), answer('max-age=1'))
  for (let k = 1; k <= 3; k++) first.keep(FILE, k * 10, 10, bytesOf(10, k), fresh)
  await first.idle()
  clock = 5000
  memory.reads.length = 0
  const next = cacheRangeStore(
    memory.storage,
    { bytes: 45, entries: 100, pending: 1000, sweep: 0 },
    () => clock,
  )
  // Kept again before the index is read: counted once, so nothing valid is trimmed for it.
  next.keep(FILE, 10, 10, bytesOf(10, 1), fresh)
  assert.ok(await next.read(FILE, 20, 10), 'a fresh range of the last visit')
  assert.ok(await next.read(FILE, 30, 10))
  assert.ok(await next.read(FILE, 10, 10))
  assert.equal(memory.reads.filter((key) => key.includes('index')).length, 1, 'one index read')
  next.keep(FILE, 40, 10, bytesOf(10), fresh)
  next.keep(FILE, 50, 10, bytesOf(10), fresh)
  await next.idle()
  const kept = memory.ranges()
  assert.ok(!kept.includes(rangeKey(FILE, 0, 4)), 'the one out of date dropped')
  assert.ok(kept.includes(rangeKey(FILE, 50, 10)) && kept.includes(rangeKey(FILE, 40, 10)))
  assert.ok(!kept.includes(rangeKey(FILE, 20, 10)), 'the oldest written went first')
  assert.ok(kept.includes(rangeKey(FILE, 10, 10)), 'the one written again on this visit stays')
})

test('a range no index names is dropped as the next visit reads the index', async () => {
  const memory = memoryStorage()
  memory.entries.set(rangeKey(FILE, 0, 4), { body: bytesOf(4), headers: new Headers() })
  const store = cacheRangeStore(memory.storage, LIMITS)
  assert.equal(await store.read(FILE, 0, 4), undefined)
  await store.idle()
  assert.deepEqual(memory.ranges(), [])
})

/** A server answering each range with its bytes, each byte its offset, under `control`: the
 *  ranges asked. */
function rangeServer(t: TestContext, control: string) {
  const asked: string[] = []
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    const range = new Headers(init.headers).get('range')!
    asked.push(range)
    const [from, to] = range.slice(6).split('-').map(Number)
    const body = Uint8Array.from({ length: to - from + 1 }, (_, k) => (from + k) & 255)
    return new Response(body, {
      status: 206,
      headers: {
        'cache-control': control,
        etag: '"v1"',
        'content-range': `bytes ${from}-${to}/4096`,
      },
    })
  })
  return asked
}

test('a range read through a page cache is kept, and the next visit reads it with no request, counted by its meter', async (t) => {
  const asked = rangeServer(t, 'public, max-age=600')
  const { storage } = memoryStorage()
  const visit = (kept: RangeStore | undefined) => {
    const cache = createPageCache()
    cache.rangeStore = () => kept
    return cache
  }
  const store = cacheRangeStore(storage, LIMITS)
  const first = await visit(store).readRange(FILE, 16, 8)
  assert.deepEqual([...new Uint8Array(first)], [16, 17, 18, 19, 20, 21, 22, 23])
  await store.idle()
  const heard: [number, number][] = []
  const meter = byteMeter((loaded, total) => heard.push([loaded, total]))
  meter.plan(new Map([[FILE, 8]]))
  const again = await visit(cacheRangeStore(storage, LIMITS)).readRange(FILE, 16, 8, { meter })
  assert.deepEqual([...new Uint8Array(again)], [16, 17, 18, 19, 20, 21, 22, 23])
  assert.deepEqual(asked, ['bytes=16-23'], 'read once, from the network')
  assert.deepEqual(heard.at(-1), [8, 8], 'the bytes held counted as read')
  await visit(undefined).readRange(FILE, 16, 8)
  assert.equal(asked.length, 2, 'the store off: the network')
})

test('a range its server does not mark fresh is never kept: the next visit asks it again', async (t) => {
  const asked = rangeServer(t, 'no-cache')
  const { storage, ranges } = memoryStorage()
  const store = cacheRangeStore(storage, LIMITS)
  const cache = createPageCache()
  cache.rangeStore = () => store
  await cache.readRange(FILE, 0, 8)
  await store.idle()
  await cache.readRange(FILE, 0, 8)
  assert.deepEqual(ranges(), [])
  assert.equal(asked.length, 2)
})

/** The ranges the index the origin holds names, by key. */
async function indexed(storage: CacheStorage) {
  const stored = await (
    await storage.open('trillion3d-ranges-2')
  ).match('https://trillion3d.invalid/range-store-index')
  const file = (await stored?.json()) as { urls: string[]; ranges: number[][] } | undefined
  return (file?.ranges ?? []).map(([at, offset, length]) =>
    rangeKey(file!.urls[at], offset, length),
  )
}

// A range the index names but the cache lost is dropped as it is missed: the index written next no
// longer names it, so it is neither counted in the bounds nor asked again (#1677). Mutant: forgotten
// only, the stored index brings it back at the next write.
test('a range missed in the cache is dropped from the index for good', async () => {
  const memory = memoryStorage()
  const first = cacheRangeStore(memory.storage, LIMITS)
  first.keep(FILE, 0, 4, bytesOf(4), fresh)
  first.keep(FILE, 4, 4, bytesOf(4), fresh)
  await first.idle()
  memory.entries.delete(rangeKey(FILE, 0, 4))
  const next = cacheRangeStore(memory.storage, LIMITS)
  assert.equal(await next.read(FILE, 0, 4), undefined)
  await next.idle()
  assert.deepEqual(await indexed(memory.storage), [rangeKey(FILE, 4, 4)])
})

// A return visit's first range waits for the index alone, never for the listing of every key the
// origin holds, which the sweep does later in the background (#1677). Mutant: the listing awaited.
test("a return visit's first read waits for the index, not for the listing of every key", async () => {
  const memory = memoryStorage()
  const first = cacheRangeStore(memory.storage, LIMITS)
  first.keep(FILE, 0, 4, bytesOf(4, 7), fresh)
  await first.idle()
  memory.state.listing = true
  const next = cacheRangeStore(memory.storage, LIMITS)
  try {
    const read = await Promise.race([
      next.read(FILE, 0, 4),
      new Promise((resolve) => setTimeout(() => resolve('waited'), 200)),
    ])
    assert.ok(read instanceof ArrayBuffer, 'read before the listing ends')
  } finally {
    memory.state.listing = false
  }
  await next.idle()
})

// A range another page wrote and named in its index within the sweep's delay is kept: the sweep
// reads the index again before it drops a key no index names (#1677). Mutant: the sweep at the
// first use, before the other page wrote its index — its fresh range deleted.
test('the sweep spares a range another page names before it runs', async () => {
  const memory = memoryStorage()
  const other = cacheRangeStore(memory.storage, LIMITS)
  other.keep(FILE, 0, 4, bytesOf(4), fresh)
  await new Promise((resolve) => setTimeout(resolve, 5))
  assert.deepEqual(memory.ranges(), [rangeKey(FILE, 0, 4)], 'written, its index not yet')
  const page = cacheRangeStore(memory.storage, { ...LIMITS, sweep: 300 })
  assert.equal(await page.read(FILE, 8, 4), undefined)
  await new Promise((resolve) => setTimeout(resolve, 50))
  await other.flush()
  await page.idle()
  assert.deepEqual(memory.ranges(), [rangeKey(FILE, 0, 4)])
  assert.ok(await cacheRangeStore(memory.storage, LIMITS).read(FILE, 0, 4))
  await other.idle()
})

// The keys a page dropped are kept only while the stored index still names them: one that another
// page keeps again later is read here again (#1677). Mutant: every key dropped kept for the page's
// life — the set grows without bound, and the range is never read again.
test('a key dropped is forgotten once no index names it, and read again once another page keeps it', async () => {
  const memory = memoryStorage()
  const first = cacheRangeStore(memory.storage, LIMITS)
  first.keep(FILE, 0, 4, bytesOf(4), fresh)
  await first.idle()
  memory.entries.delete(rangeKey(FILE, 0, 4))
  const page = cacheRangeStore(memory.storage, LIMITS)
  assert.equal(await page.read(FILE, 0, 4), undefined, 'lost: dropped')
  await page.flush()
  await page.flush()
  const again = cacheRangeStore(memory.storage, LIMITS)
  again.keep(FILE, 0, 4, bytesOf(4, 9), fresh)
  await again.idle()
  await page.flush()
  assert.deepEqual([...new Uint8Array((await page.read(FILE, 0, 4))!)], [9, 9, 9, 9])
  await page.idle()
})
