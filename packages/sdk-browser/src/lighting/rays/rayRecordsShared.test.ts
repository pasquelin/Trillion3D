// The records a ray decodes for placements of one geometry wearing other surfaces
// (`createRayRecords`): one record a cluster record, each with its own surface's rule, and a move of
// the pool rewrites all of them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { NO_INDEX } from '../../../../math/src/constants.ts'
import { fromF32Bits } from '../../../../math/src/float/bits.ts'
import type { WebgpuPagesCore } from '../../frame/backend/runtime.ts'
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
  const rt = {
    layout: {
      recordOf: (page: number) => recs[page],
      clusters: {
        offsetOf: (page: number) => slots.get(recs[page]!.url) ?? -1,
        refusedFlag: () => 0,
      },
      placement: { baseOfRoot: [0, 1], packedCount: 2 },
      packedPages: recs,
    },
    vis: { geometryBlocks: new Map() },
  } as unknown as WebgpuPagesCore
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
    recordCount: 1,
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
  // The page moves in the pool: both records read the slot again.
  records.takeDirty()
  slots.set('quad', 80)
  records.moved(0)
  assert.equal(records.words[0], 81, 'the first reads the new slot')
  assert.equal(records.words[RECORD_WORDS], 81, 'and so does the second, which shares it')
  records.dispose()
})
