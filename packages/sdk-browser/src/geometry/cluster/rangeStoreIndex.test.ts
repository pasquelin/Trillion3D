// The range store's index (`rangeStore.ts`) across visits: read once, the oldest written trimmed
// first; a range no index names, or the cache lost, dropped for good; the sweep run in the
// background, after the first read, sparing what another page names (#1677).
import test from 'node:test'
import assert from 'node:assert/strict'
import { cacheRangeStore, rangeKey } from './rangeStore.ts'
import { FILE, LIMITS, answer, bytesOf, fresh, memoryStorage } from './rangeStore.fixture.ts'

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
