// The range store (`rangeStore.ts`): a ranged read goes past the browser's HTTP cache, whose lock
// on one address sends the ranges of a file one at a time; the store keeps each range under a key
// of its own while its server marks it fresh, so a second visit reads it with no request (#1677).
// Bounded, the oldest let go first; out of date, read again; off, never read nor written.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { cacheRangeStore, freshness, rangeKey, type RangeStore } from './rangeStore.ts'
import { createPageCache } from '../streaming/pageCache.ts'

const FILE = 'http://cache/world.bin'

/** An origin's Cache API held in memory: its entries by key, in the order written. */
function memoryStorage() {
  const entries = new Map<string, { body: ArrayBuffer; headers: Headers }>()
  const keyOf = (request: RequestInfo | URL) =>
    typeof request === 'string' ? request : request instanceof URL ? request.href : request.url
  const cache = {
    async match(request: RequestInfo | URL) {
      const kept = entries.get(keyOf(request))
      return kept && new Response(kept.body.slice(0), { headers: kept.headers })
    },
    async put(request: RequestInfo | URL, response: Response) {
      const key = keyOf(request)
      const body = await response.arrayBuffer()
      entries.delete(key)
      entries.set(key, { body, headers: response.headers })
    },
    async delete(request: RequestInfo | URL) {
      return entries.delete(keyOf(request))
    },
    async keys() {
      return [...entries.keys()].map((key) => new Request(key))
    },
  }
  return { storage: { open: async () => cache } as unknown as CacheStorage, entries }
}

/** The turns a store's writes and drops take to land. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 5))

const headers = (control: string, age?: number) =>
  new Headers({ 'cache-control': control, ...(age !== undefined && { age: String(age) }) })

test('a range is fresh for its max-age past its age, a year when immutable, never without a lifetime', () => {
  assert.equal(freshness(headers('public, max-age=600')), 600_000)
  assert.equal(freshness(headers('max-age=600', 100)), 500_000)
  assert.equal(freshness(headers('max-age=600', 900)), 0)
  assert.equal(freshness(headers('immutable')), 365 * 24 * 3600 * 1000)
  assert.equal(freshness(headers('max-age=60, immutable')), 60_000)
  for (const control of ['no-cache', 'no-store, max-age=600', 'max-age=600, no-cache', ''])
    assert.equal(freshness(headers(control)), 0, control)
  assert.equal(freshness(new Headers()), 0)
})

test('a range kept is read back under its own key while fresh; out of date, read again and dropped', async () => {
  const { storage, entries } = memoryStorage()
  let clock = 1000
  const store = cacheRangeStore(storage, undefined, () => clock)
  const bytes = new Uint8Array([1, 2, 3, 4]).buffer
  store.keep(FILE, 8, 4, bytes, headers('max-age=10'))
  store.keep(FILE, 0, 4, new Uint8Array(4).buffer, headers('no-cache'))
  await settled()
  assert.deepEqual([...entries.keys()], [rangeKey(FILE, 8, 4)], 'the fresh one alone')
  assert.deepEqual([...new Uint8Array((await store.read(FILE, 8, 4))!)], [1, 2, 3, 4])
  assert.equal(await store.read(FILE, 0, 4), undefined)
  assert.equal(await store.read(FILE, 8, 3), undefined, 'another range is another key')
  clock += 10_000
  assert.equal(await store.read(FILE, 8, 4), undefined, 'out of date')
  await settled()
  assert.equal(entries.size, 0, 'and dropped')
})

test('the store is bounded: past its bytes or its count, the oldest ranges go first', async () => {
  const { storage, entries } = memoryStorage()
  const store = cacheRangeStore(storage, { bytes: 100, entries: 8 })
  for (let k = 0; k < 12; k++)
    store.keep(FILE, k * 10, 10, new Uint8Array(10).fill(k).buffer, headers('max-age=600'))
  await settled()
  const kept = [...entries.keys()]
  assert.ok(kept.length <= 8, `${kept.length} ranges kept`)
  assert.ok(kept.length * 10 <= 100)
  assert.equal(kept.at(-1), rangeKey(FILE, 110, 10), 'the newest stays')
  assert.ok(!kept.includes(rangeKey(FILE, 0, 10)), 'the oldest went')
})

test('a store opened on the next visit lists what the origin holds: out of date dropped, the bound kept', async () => {
  const { storage, entries } = memoryStorage()
  let clock = 0
  const first = cacheRangeStore(storage, undefined, () => clock)
  first.keep(FILE, 0, 4, new Uint8Array(4).buffer, headers('max-age=1'))
  for (let k = 1; k <= 6; k++)
    first.keep(FILE, k * 4, 4, new Uint8Array(4).buffer, headers('max-age=600'))
  await settled()
  clock = 5000
  const next = cacheRangeStore(storage, { bytes: 1000, entries: 4 }, () => clock)
  assert.ok(await next.read(FILE, 24, 4), 'a fresh range of the last visit')
  await settled()
  assert.ok(!entries.has(rangeKey(FILE, 0, 4)), 'the one out of date dropped')
  assert.ok(entries.size <= 4, `${entries.size} kept past the bound of 4`)
  assert.equal(await next.read(FILE, 400, 4), undefined, 'a key not listed is not asked')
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
      headers: { 'cache-control': control, 'content-range': `bytes ${from}-${to}/4096` },
    })
  })
  return asked
}

test('a range read through a page cache is kept, and the next visit reads it with no request', async (t) => {
  const asked = rangeServer(t, 'public, max-age=600')
  const { storage } = memoryStorage()
  const store = cacheRangeStore(storage)
  const visit = (kept: RangeStore | undefined) => {
    const cache = createPageCache()
    cache.rangeStore = () => kept
    return cache
  }
  const first = await visit(store).readRange(FILE, 16, 8)
  assert.deepEqual([...new Uint8Array(first)], [16, 17, 18, 19, 20, 21, 22, 23])
  await settled()
  const again = await visit(cacheRangeStore(storage)).readRange(FILE, 16, 8)
  assert.deepEqual([...new Uint8Array(again)], [16, 17, 18, 19, 20, 21, 22, 23])
  assert.deepEqual(asked, ['bytes=16-23'], 'read once, from the network')
  await visit(undefined).readRange(FILE, 16, 8)
  assert.equal(asked.length, 2, 'the store off: the network')
})

test('a range its server does not mark fresh is never kept: the next visit asks it again', async (t) => {
  const asked = rangeServer(t, 'no-cache')
  const { storage, entries } = memoryStorage()
  const cache = createPageCache()
  cache.rangeStore = () => cacheRangeStore(storage)
  await cache.readRange(FILE, 0, 8)
  await settled()
  await cache.readRange(FILE, 0, 8)
  assert.equal(entries.size, 0)
  assert.equal(asked.length, 2)
})
