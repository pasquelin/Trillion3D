// The pins follow what arrives, never what waits: a root cover of a hundred thousand pages still
// on their way costs the pin step of each image no question to the cache — each arrival is read
// once, and the page it brings is pinned then.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createWebgpuPageTracking } from '../rows/page/pageTracking.ts'
import { createWebgpuPinUpdater } from './pinUpdater.ts'
import { rec, setsOver } from './sets.fixture.ts'
import { createCoverKeys } from './coverKeys.ts'

/** A pool that holds what it loads, hands the pin step what arrived since it last asked, and pins:
 *  what the pin step reads of the GPU page cache (`../pages/pool/pages.ts`). */
function arrivalPool() {
  const resident = new Set<string>(),
    pins = new Set<string>(),
    arrivals: string[] = []
  return {
    pins,
    get: (url: string) => resident.has(url) || undefined,
    load(url: string) {
      resident.add(url)
      arrivals.push(url)
    },
    takeArrivals(visit: (url: string) => void) {
      for (const url of arrivals) visit(url)
      arrivals.length = 0
    },
    takeUnpinned() {},
    pin: (url: string) => void pins.add(url),
    isPinned: (url: string) => pins.has(url),
    unpin: (url: string) => pins.delete(url),
    stats: () => ({ pinned: pins.size }),
  }
}

for (const count of [1e3, 1e5])
  test(`${count} covered pages waiting: the pin step asks the cache of each once, and pins one on arrival`, () => {
    const pages = Array.from({ length: count }, (_, k) => rec(`p${k}`, 0))
    const tracking = createWebgpuPageTracking(pages)
    const bootstrapKey = createCoverKeys(tracking.keyCount)
    bootstrapKey.holders.fill(1)
    const sets = setsOver(tracking, bootstrapKey, pages)
    const cache = arrivalPool(),
      gets = { count: 0 }
    const get = cache.get
    cache.get = (url: string) => (gets.count++, get(url))
    const pins = createWebgpuPinUpdater({
      tracking,
      sets,
      bootstrapKey,
      deferredDrops: new Set(),
      traceEnabled: false,
      traceDiagnostic: () => {},
    })
    pins(cache as never, [], 1, () => {})
    assert.equal(gets.count, count, 'the cover at open, each key asked once')
    for (let frame = 2; frame < 6; frame++) {
      gets.count = 0
      pins(cache as never, [], frame, () => {})
      assert.equal(gets.count, 0, `frame ${frame}: ${gets.count} cache reads`)
    }
    cache.load('p7')
    pins(cache as never, [], 6, () => {})
    assert.ok(cache.pins.has('p7'), 'the page that arrived is pinned')
    assert.equal(cache.pins.size, 1)
  })

// A trace never costs more than what it describes (#1677): the pin step's trace names the root
// cover by a probe of its keys, kept by the cover's own difference, never by a walk of the whole
// catalogue at each image — a city's catalogue under a cover of fourteen thousand pages froze its
// page for minutes, a trace attached.
test('the pin trace names the cover without walking the catalogue', () => {
  const count = 1e5
  const pages = Array.from({ length: count }, (_, k) => rec(`p${k}`, 0))
  const tracking = createWebgpuPageTracking(pages)
  const bootstrapKey = createCoverKeys(tracking.keyCount)
  bootstrapKey.holders[3] = bootstrapKey.holders[9] = 1
  const sets = setsOver(tracking, bootstrapKey, pages)
  const cache = arrivalPool()
  const traced: Record<string, unknown>[] = []
  const pins = createWebgpuPinUpdater({
    tracking,
    sets,
    bootstrapKey,
    deferredDrops: new Set(),
    traceEnabled: true,
    traceDiagnostic: (_phase, _message, details) =>
      void traced.push(typeof details === 'function' ? details() : details),
  })
  const reads = { count: 0 }
  const holders = bootstrapKey.holders
  bootstrapKey.holders = new Proxy(holders, {
    get: (target, key) => (reads.count++, Reflect.get(target, key)),
  })
  cache.load('p3')
  pins(cache as never, [], 1, () => {})
  cache.load('p9')
  pins(cache as never, [], 2, () => {})
  assert.equal(traced.length, 2, 'each image that pinned is traced')
  assert.ok(reads.count < 16, `${reads.count} reads of the catalogue's holders`)
  const bootstrap = traced[1].bootstrap as { count: number }
  assert.equal(bootstrap.count, 2, 'the cover named: its two pages')
})
