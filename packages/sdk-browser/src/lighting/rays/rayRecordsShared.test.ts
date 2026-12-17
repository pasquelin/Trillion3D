// The records a ray decodes for placements of one geometry wearing other surfaces
// (`createRayRecords`): one record a cluster record, each with its own surface's rule; a move of the
// pool names each share, and each call rewrites the record of the share it names alone.
import test from 'node:test'
import assert from 'node:assert/strict'
import { NO_INDEX } from '../../../../math/src/constants.ts'
import { fromF32Bits } from '../../../../math/src/float/bits.ts'
import { recordsRuntime } from './rayRecords.fixture.ts'
import { createResidencyFollower } from '../../geometry/residency/residencyFollow.ts'
import { createPackedInstances } from '../../geometry/rows/instances.ts'
import { postPackedBases } from '../../geometry/selection/placements.ts'
import type { PageRec } from '../../geometry/selection/types.ts'
import type { CutTables } from '../../geometry/dag/cut/cutReaders.ts'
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
  const tables = {
    views: undefined,
    treeRoot: NO_INDEX,
    placements: 2,
    cutLinks: [
      { pageBase: 0, pageCount: 1 },
      { pageBase: 1, pageCount: 1 },
    ],
    // One page residency for both, a cluster record each: two shares.
    shares: [0, 1],
    recordShift: new Uint32Array([0, 0xffffffff]),
    infoCount: 2,
    infoShift: new Uint32Array([0, 0]),
  } as unknown as CutTables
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
  const tables = {
    views: undefined,
    treeRoot: NO_INDEX,
    placements: SHARES,
    cutLinks: ranks.map((k) => ({ pageBase: k, pageCount: 1 })),
    shares: ranks,
    // One page residency for all, a cluster record each.
    recordShift: Uint32Array.from(ranks, (k) => -k >>> 0),
    infoCount: SHARES,
    infoShift: new Uint32Array(SHARES),
  } as unknown as CutTables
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
  records.sync({
    views: undefined,
    treeRoot: NO_INDEX,
    placements: 4,
    cutLinks: [0, 1, 2, 3].map((k) => ({ pageBase: k, pageCount: 1 })),
    shares: [0, 1, 2],
    recordShift: Uint32Array.from([0, 1, 2, 3], (k) => -k >>> 0),
    infoCount: 3,
    infoShift: Uint32Array.from([0, 0, 0, -2 >>> 0]),
  } as unknown as CutTables)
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
