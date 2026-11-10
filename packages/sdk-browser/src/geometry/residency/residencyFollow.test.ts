// A pooled key names every placement's packed rank at its arrival (`onOffsetChange`), whether a
// cluster record was written or not; and a page's slot is read on the cache,
// never mirrored (`../clusters/pageState.ts`): a slot the cache moved is the one every reader sees, before
// any sync, and nothing is ever rebuilt from the catalogue.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createResidencyFollower } from './residencyFollow.ts'
import { createGpuPageCache } from '../pages/pool/pages.ts'
import { createClusterState } from '../clusters/clusterState.ts'
import { pageAddress } from '../rows/page/pageSlots.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { lcgRandom } from '../../../../math/src/sequence/random.ts'
import type { PageRec } from '../selection/types.ts'
import { createPackedInstances } from '../rows/instances.ts'
import { postPackedBases } from '../selection/placements.ts'
import { appendAll } from '../../../../math/src/sequence/lists.ts'

const LIMITS = { maxBufferSize: 1 << 20, maxStorageBufferBindingSize: 1 << 20 }

test('a key the pool takes is noted for each placement at its arrival, before any record', () => {
  const noted: number[][] = []
  const arrivals: [string, number][] = [
    ['k', 16],
    ['k', -1],
  ]
  const cache = {
    drainResidencyChanges(keys: string[], slots: number[]) {
      const [key, words] = arrivals.shift()!
      keys.push(key)
      slots.push(words)
    },
  }
  const follower = createResidencyFollower({
    table: {
      // Key `k` at packed ranks 0 and 2: two placements of one primitive page.
      instances: {
        each(key: string, visit: (packed: number) => void) {
          if (key === 'k') [0, 2].forEach((packed) => visit(packed))
          return key === 'k'
        },
        eachPrimitive: () => {},
      },
    },
    getCache: () => cache,
    onOffsetChange: (page, words) => noted.push([page, words]),
  })
  follower.sync()
  follower.sync()
  assert.deepEqual(
    noted,
    [
      [0, 16],
      [2, 16],
      [0, -1],
      [2, -1],
    ],
    'arrival, then departure',
  )
})

test('a key that moved is followed once per primitive page, by its least rank, whatever its placements', () => {
  // Two primitives: `a` placed three times, `b` once; page `k` belongs to both.
  const k = { url: 'k' } as PageRec,
    a = [{ url: 'a0' } as PageRec, k],
    b = [k]
  const roots = [{ pages: a }, { pages: b }, { pages: a }, { pages: a }]
  const instances = createPackedInstances(roots, postPackedBases(roots))
  const keys = [pageAddress(k)]
  const ranks: number[] = [],
    primitives: number[] = []
  const follower = createResidencyFollower({
    table: { instances },
    getCache: () => ({
      drainResidencyChanges: (into: string[], slots: number[]) => (
        appendAll(into, keys.splice(0)),
        slots.push(4)
      ),
    }),
    onOffsetChange: (page) => ranks.push(page),
    onPrimitiveChange: (page) => primitives.push(page),
  })
  follower.sync()
  assert.deepEqual(
    ranks.sort((x, y) => x - y),
    [1, 2, 4, 6],
    'every placement of the page',
  )
  assert.deepEqual(primitives, [1, 2], 'one call a primitive: its first placement')
})

/** Eight pages of one placement over a real page cache of `slots` slots, the cluster state reading
 *  its slots on it. */
function pooled(slots: number) {
  const { device } = fakeDevice({ limits: LIMITS })
  const cache = createGpuPageCache(
    device,
    { read: async () => new Uint8Array(8) },
    { pageBytes: 8, slots },
  )
  const pages = Array.from({ length: 8 }, (_, i) => ({ url: `p${i}` }) as PageRec)
  const clusters = createClusterState(pages, undefined, (address) => cache.slotWords(address))
  return { cache, pages, clusters }
}

test('a slot the cache moves is the one every instance reads, before any sync', async () => {
  const { cache, pages, clusters } = pooled(4)
  for (const page of pages.slice(0, 4)) await cache.load(pageAddress(page))
  for (const page of pages.slice(0, 3)) cache.unload(pageAddress(page))
  const before = clusters.offsetOf(3)
  // The pool shrinks past the last slot: its page moves to the lowest free one (a page the
  // shrunk pool still holds keeps its bytes), and no journal was drained.
  await cache.resize(2)
  const moved = cache.get(pageAddress(pages[3]))!
  assert.notEqual(moved.offset / 4, before, 'the page moved')
  assert.equal(clusters.offsetOf(3), moved.offset / 4)
})

test('loads, evictions and resizes: every instance reads the cache, never a stale slot', async () => {
  const { cache, pages, clusters } = pooled(6)
  const next = lcgRandom(0x1527)
  for (let step = 0; step < 200; step++) {
    const pick = Math.floor(next() * pages.length),
      key = pageAddress(pages[pick]),
      roll = next()
    if (roll < 0.6) await cache.load(key).catch(() => {})
    else if (roll < 0.85) cache.unload(key)
    else await cache.resize(3 + Math.floor(next() * 4))
    for (let page = 0; page < pages.length; page++) {
      const held = cache.get(pageAddress(pages[page]))
      assert.equal(clusters.offsetOf(page), held ? held.offset / 4 : -1, `page ${page} at ${step}`)
    }
  }
})
