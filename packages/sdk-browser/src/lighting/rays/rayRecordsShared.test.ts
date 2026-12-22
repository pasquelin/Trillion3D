// The records a ray decodes for placements of one geometry wearing other surfaces
// (`createRayRecords`): one record a cluster record, each with its own surface's rule; a move of the
// pool names each share, and each call rewrites the record of the share it names alone.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fromF32Bits } from '../../../../math/src/float/bits.ts'
import { SLOT_CLUSTERS } from '../../geometry/dag/pack/packSlots.ts'
import { recordsRuntime, recordTables } from './rayRecords.fixture.ts'
import { createResidencyFollower } from '../../geometry/residency/residencyFollow.ts'
import { createPackedInstances } from '../../geometry/rows/instances.ts'
import { postPackedBases } from '../../geometry/selection/placements.ts'
import type { PageRec } from '../../geometry/selection/types.ts'
import {
  createRayRecords,
  RECORD_DRAWABLE,
  RECORD_ROTATION,
  RECORD_SPRITE_FIXED,
  RECORD_WORDS,
} from './rayRecords.ts'

type Sprite = { rotation: number; sizeAttenuation: boolean }

const flags = (words: Uint32Array, r: number) => words[r * RECORD_WORDS + 1]!
/** Record `r`'s rotation, read back as the float it was written. */
const rotation = (words: Uint32Array, r: number) =>
  fromF32Bits(words[r * RECORD_WORDS + RECORD_ROTATION]!)

// Two sprites of one geometry share its pages' residency, each wearing its own surface: the rasters
// read each one's rule from its own cluster records (`infoShift`), and so does a ray.
test("placements of one geometry wearing other sprite surfaces each have a record of their own surface's rule", () => {
  const slots = new Map([['quad', 40]])
  const record = (sprite: Sprite) => ({
    url: 'quad',
    depthLayer: 0,
    attributes: {},
    geometryPage: { url: 'quad', vertexCount: 4, indexCount: 6, flags: 0, bytes: 64 },
    material: { version: 0, lineWidth: 0, sprite },
  })
  const recs = [
    record({ rotation: 0.75, sizeAttenuation: true }),
    record({ rotation: 0, sizeAttenuation: false }),
  ]
  const rt = recordsRuntime(recs, slots, [0, 1])
  // One page residency for both, a cluster record each: two shares.
  const tables = recordTables(
    [
      { pageBase: 0, pageCount: 1 },
      { pageBase: 1, pageCount: 1 },
    ],
    [0, 1],
    { record: [0, -1], info: [0, 0] },
    2,
  )
  const records = createRayRecords(rt)
  records.sync(tables)
  const { words } = records
  assert.equal(rotation(words, 0), 0.75, 'the first wears its own rotation')
  assert.equal(flags(words, 0) & RECORD_SPRITE_FIXED, 0, 'and shrinks with distance')
  assert.equal(rotation(words, 1), 0, 'the second its own')
  assert.ok(flags(words, 1) & RECORD_SPRITE_FIXED, 'and keeps its size on screen')
  assert.ok(flags(words, 1) & RECORD_DRAWABLE, 'its page in the pool, tested')
  // The page moves in the pool: the residency log names it once a share, by its least packed rank
  // (`eachPrimitive`), and each record reads the slot again.
  records.takeDirty()
  slots.set('quad', 80)
  records.moved(0)
  records.moved(1)
  assert.equal(records.words[0], 81, 'the first reads the new slot')
  assert.equal(records.words[RECORD_WORDS], 81, 'and so does the second, which shares it')
  records.dispose()
})

// Fifty surfaces on one geometry: a move of its page names each share once (`eachPrimitive`), and
// each call rewrites the record of the share it names, never all fifty — fifty writes, not 2,500.
test('a page moved under fifty surfaces rewrites each record once', () => {
  const SHARES = 50
  const slots = new Map([['quad', 40]])
  const recs = Array.from({ length: SHARES }, (_, k) => ({
    url: 'quad',
    depthLayer: 0,
    attributes: {},
    geometryPage: { url: 'quad', vertexCount: 4, indexCount: 6, flags: 0, bytes: 64 },
    material: { version: k, lineWidth: 0 },
  }))
  const ranks = recs.map((_, k) => k)
  const rt = recordsRuntime(recs, slots, ranks)
  // One page residency for all, a cluster record each.
  const tables = recordTables(
    ranks.map((k) => ({ pageBase: k, pageCount: 1 })),
    ranks,
    { record: ranks.map((k) => -k), info: ranks.map(() => 0) },
    SHARES,
  )
  const records = createRayRecords(rt)
  records.sync(tables)
  let writes = 0
  const read = rt.layout.recordOf
  rt.layout.recordOf = (page: number) => (writes++, read(page))
  slots.set('quad', 80)
  for (const k of ranks) records.moved(k)
  assert.ok(writes <= 2 * SHARES, `${writes} record writes for ${SHARES} shares`)
  for (const k of ranks) assert.equal(records.words[k * RECORD_WORDS], 81, `record ${k} moved`)
  records.dispose()
})

// The move as the engine names it: the residency log's follower over the packed instances, roots of
// three surfaces on one geometry — the second placed twice —, each its own `pages`. The follower
// names each share once by its least rank (`eachPrimitive`), and every record reads the new slot.
test('a page the residency log moves under three surfaces reaches every record through the follower', () => {
  const slots = new Map([['quad', 40]])
  const surface = (k: number) =>
    [
      {
        url: `quad#${k}`,
        depthLayer: 0,
        attributes: {},
        geometryPage: { url: 'quad', vertexCount: 4, indexCount: 6, flags: 0, bytes: 64 },
        material: { version: k, lineWidth: 0 },
      },
    ] as unknown as PageRec[]
  const [a, b, c] = [surface(0), surface(1), surface(2)]
  const roots = [{ pages: a }, { pages: b }, { pages: c }, { pages: b }]
  const placement = postPackedBases(roots)
  const instances = createPackedInstances(roots, placement)
  const recs = roots.flatMap((root) => root.pages)
  const rt = recordsRuntime(
    recs.map((rec) => ({ ...rec, url: 'quad' })),
    slots,
    Array.from(placement.baseOfRoot),
  )
  // The second surface's two placements share its record: the fourth reads the second's.
  const records = createRayRecords(rt)
  records.sync(
    recordTables(
      [0, 1, 2, 3].map((k) => ({ pageBase: k, pageCount: 1 })),
      [0, 1, 2],
      { record: [0, -1, -2, -3], info: [0, 0, 0, -2] },
      3,
    ),
  )
  const moved = ['quad']
  const follower = createResidencyFollower({
    table: { instances },
    getCache: () => ({
      drainResidencyChanges: (keys: string[], words: number[]) => {
        for (const key of moved.splice(0)) {
          keys.push(key)
          words.push(80)
        }
      },
    }),
    onPrimitiveChange: (page) => records.moved(page),
  })
  let writes = 0
  const read = rt.layout.recordOf
  rt.layout.recordOf = (page: number) => (writes++, read(page))
  slots.set('quad', 80)
  follower.sync()
  for (const r of [0, 1, 2]) assert.equal(records.words[r * RECORD_WORDS], 81, `record ${r} moved`)
  assert.ok(writes <= 2 * 3, `${writes} record writes for three shares`)
  records.dispose()
})

// The actors of a world take the packing's slots in turn (`../../geometry/dag/pack/packSlots.ts`):
// the records of a slot are those of the actor in it, and none of one that left it.

/** A root of one page then actors of `counts` pages, over the packing's `count` slots, all empty; the
 *  pages in the pool, by their packed rank; and `leave` and `take`, a slot moved. */
function slotted(counts: readonly number[], count: number, material: object) {
  const links = [1, ...counts].map((pageCount, w, all) => ({
      ...{ pageCount, pageBase: all.slice(0, w).reduce((sum, n) => sum + n, 0) },
    })),
    pages = links.reduce((sum, { pageCount }) => sum + pageCount, 0),
    recs = Array.from({ length: pages }, (_, page) => ({
      ...{ url: `${page}`, depthLayer: 0, attributes: {}, material },
      geometryPage: { url: `${page}`, vertexCount: 4, indexCount: 6, flags: 0, bytes: 64 },
    })),
    inPool = new Map(recs.map(({ url }, page) => [url, 1000 + page])),
    shares: number[] = [0, ...new Array<number>(count).fill(-1)]
  const tables = recordTables(
    links,
    shares,
    { record: links.map(() => 0), info: links.map((_, w) => (w ? 0x80000000 : 0)) },
    1 + count * SLOT_CLUSTERS,
  )
  const slots = { firstShare: 1, infoBase: 1, count, revision: 0, takes: new Uint32Array(count) }
  Object.assign(tables, { slots, shares })
  const records = createRayRecords(
    recordsRuntime(
      recs,
      inPool,
      links.map(({ pageBase }) => pageBase),
    ),
  )
  return {
    ...{ records, inPool, links },
    sync: () => records.sync(tables),
    leave(at: number) {
      tables.infoShift[shares[1 + at]] = 0x80000000
      shares[1 + at] = -1
      slots.revision++
    },
    take(at: number, w: number) {
      tables.infoShift[w] = (1 + at * SLOT_CLUSTERS - links[w].pageBase) >>> 0
      shares[1 + at] = w
      slots.takes[at]++
      slots.revision++
    },
    slotOf: (record: number) => records.words[record * RECORD_WORDS] - 1,
  }
}
const plain = { version: 0, lineWidth: 0 }

test('the records of a slot follow the actor that takes it', () => {
  const { records, inPool, sync, take, leave, slotOf } = slotted([1, 1], 1, plain)
  assert.equal(sync(), true)
  assert.deepEqual([slotOf(0), slotOf(1)], [1000, -1], 'an empty slot')
  records.takeDirty()
  take(0, 1)
  assert.equal(sync(), false, 'nothing else written again')
  assert.equal(slotOf(1), 1001)
  assert.deepEqual([...records.takeDirty()], [1])
  leave(0)
  take(0, 2)
  sync()
  assert.equal(slotOf(1), 1002, 'another in its place')
  // The one that left moves in the pool: no record of the slot is its own.
  inPool.set('1', 1500)
  records.moved(1)
  assert.equal(slotOf(1), 1002)
  leave(0)
  sync()
  assert.ok(records.words.subarray(RECORD_WORDS).every((word) => word === 0))
  assert.equal(slotOf(0), 1000)
  records.dispose()
})

test('an actor come back to its slot between two syncs is read again', () => {
  const { records, inPool, sync, take, leave, slotOf } = slotted([1], 1, plain)
  take(0, 1)
  sync()
  leave(0)
  // Its page leaves the pool while no record of it is followed.
  inPool.delete('1')
  records.moved(1)
  take(0, 1)
  sync()
  assert.equal(slotOf(1), -1)
  assert.equal(records.words[RECORD_WORDS + 1] & RECORD_DRAWABLE, 0, 'no ray tests it')
  records.dispose()
})

test('an actor of two slots keeps its records whole over those of the one that left the second', () => {
  const line = { version: 0, lineWidth: 2 }
  const { records, sync, take, leave, slotOf } = slotted([1, SLOT_CLUSTERS + 1], 2, line)
  take(1, 1)
  sync()
  assert.equal(slotOf(1 + SLOT_CLUSTERS), 1001)
  leave(1)
  take(0, 2)
  sync()
  for (let p = 0; p <= SLOT_CLUSTERS; p++) assert.equal(slotOf(1 + p), 1002 + p)
  leave(0)
  sync()
  assert.ok(records.words.subarray(RECORD_WORDS).every((word) => word === 0))
  records.dispose()
})

test('an actor that leaves costs its own clusters, however many records its surface has', () => {
  const line = { version: 0, lineWidth: 2 },
    { records, sync, take, leave } = slotted(new Array(50).fill(1), 50, line)
  for (let at = 0; at < 50; at++) take(at, 1 + at)
  sync()
  leave(7)
  // What the others' ranks cost, copied into a list of those kept.
  let copied = 0
  const { push } = Array.prototype
  Array.prototype.push = function (this: unknown[], ...values) {
    copied += values.length
    return push.apply(this, values)
  }
  try {
    sync()
  } finally {
    Array.prototype.push = push
  }
  assert.ok(copied <= 2, `${copied} copied`)
  records.dispose()
})
