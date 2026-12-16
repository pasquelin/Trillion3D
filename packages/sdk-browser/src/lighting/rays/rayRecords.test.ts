// The records a ray decodes (`createRayRecords`): a cluster the pool holds is tested, drawn by a view
// or not — no drawn cluster is read —; one the pool gives back is not; a line is met as its segments, a
// sprite as its quad turned to the camera, its rule carried; the records go up as the runs the pool's
// moves wrote.
import test from 'node:test'
import assert from 'node:assert/strict'
import { NO_INDEX } from '../../../../math/src/constants.ts'
import { fromF32Bits } from '../../../../math/src/float/bits.ts'
import { FLAG_CLUSTER_PAGE } from '../../visibility/types.ts'
import type { WebgpuPagesCore } from '../../frame/backend/runtime.ts'
import type { CutTables } from '../../geometry/dag/cut/cutReaders.ts'
import {
  createRayRecords,
  RECORD_DEPTH_SHIFT,
  RECORD_DRAWABLE,
  RECORD_LINE,
  RECORD_ROTATION,
  RECORD_SPRITE,
  RECORD_SPRITE_FIXED,
  RECORD_WORDS,
} from './rayRecords.ts'
import { depthLayerUnits, LINE_DEPTH_LAYER } from '../../../../sdk-core/src/lod/depthLayer.ts'
import { surfaceWritten } from '../../geometry/pages/surfaceWrites.ts'
import type { PageSurface } from '../../geometry/pages/surface.ts'

type Sprite = { rotation: number; sizeAttenuation: boolean }

/** Two placements of one cluster each, the second a line's, one coplanar layer over the faces it
 *  lies on: their records 3 and 5, no cluster drawn. */
function rig(aSprite?: Sprite) {
  const slots = new Map<string, number>()
  const record = (url: string, lineWidth = 0, depthLayer = 0, sprite?: Sprite) => ({
    url,
    depthLayer,
    attributes: {},
    geometryPage: { url, vertexCount: 3, indexCount: 3, flags: 0, bytes: 64 },
    material: { version: 0, lineWidth, sprite },
  })
  const recs = [record('a', 0, 0, aSprite), record('b', 2, LINE_DEPTH_LAYER)]
  const rt = {
    layout: {
      recordOf: (page: number) => recs[page],
      clusters: {
        offsetOf: (page: number) => slots.get(recs[page]?.url) ?? -1,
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
    recordCount: 8,
    cutLinks: [
      { pageBase: 0, pageCount: 1 },
      { pageBase: 1, pageCount: 1 },
    ],
    // Two page arrays, each its placement's.
    shares: [0, 1],
    recordShift: new Uint32Array([3, 4]),
    // Each its own surface: its cluster records' shift the same.
    infoCount: 8,
    infoShift: new Uint32Array([3, 4]),
  } as unknown as CutTables
  return { records: createRayRecords(rt), tables, slots, recs }
}

const flags = (words: Uint32Array, r: number) => words[r * RECORD_WORDS + 1]
/** Record `r`'s rotation, read back as the float it was written. */
const rotation = (words: Uint32Array, r: number) =>
  fromF32Bits(words[r * RECORD_WORDS + RECORD_ROTATION]!)

test('a cluster the pool holds is tested out of every view; one it gives back is not', () => {
  const { records, tables, slots } = rig()
  slots.set('a', 40)
  assert.equal(records.sync(tables), true)
  const { words } = records
  assert.equal(words[3 * RECORD_WORDS], 41, 'its slot, plus one')
  assert.equal(flags(words, 3), FLAG_CLUSTER_PAGE | RECORD_DRAWABLE, 'tested with no cluster drawn')
  assert.equal(flags(words, 5) & RECORD_DRAWABLE, 0, 'out of the pool, not tested')
  assert.ok(flags(words, 5) & RECORD_LINE, 'a line is met as its segments')
  assert.equal(flags(words, 5) & RECORD_SPRITE, 0, 'a line is no sprite')
  records.takeDirty()
  slots.delete('a')
  records.moved(0)
  assert.equal(flags(records.words, 3) & RECORD_DRAWABLE, 0, 'given back, not tested')
  assert.deepEqual([...records.takeDirty()], [3], 'one record to send')
  assert.equal(records.sync(tables), false, 'the table stands')
})

test("a sprite's record carries its rule as every raster reads it: its rotation, and whether it keeps its size on screen", () => {
  for (const sizeAttenuation of [true, false]) {
    const { records, tables, slots } = rig({ rotation: 0.75, sizeAttenuation })
    slots.set('a', 40)
    records.sync(tables)
    const { words } = records
    assert.ok(flags(words, 3) & RECORD_DRAWABLE, 'tested: its quad has an area')
    assert.ok(flags(words, 3) & RECORD_SPRITE, 'turned to the camera')
    assert.equal((flags(words, 3) & RECORD_SPRITE_FIXED) !== 0, !sizeAttenuation, 'its size rule')
    assert.equal(rotation(words, 3), 0.75, 'its rotation, in radians')
    assert.equal(flags(words, 5) & (RECORD_SPRITE | RECORD_SPRITE_FIXED), 0, 'none on a line')
    assert.equal(words[5 * RECORD_WORDS + RECORD_ROTATION], 0, 'no rotation on a line')
  }
})

test("a sprite's rotation written at run time reaches its record: the surface it wears, repainted in place", () => {
  const sprite = { rotation: 0.75, sizeAttenuation: true }
  const { records, tables, slots, recs } = rig(sprite)
  slots.set('a', 40)
  records.sync(tables)
  records.takeDirty()
  // The repaint writes the surface in place and journals it (`redeclareSurface`).
  sprite.rotation = 1.5
  surfaceWritten(recs[0]!.material as unknown as PageSurface)
  assert.equal(records.sync(tables), false, 'the table stands')
  assert.equal(rotation(records.words, 3), 1.5, 'its new rotation')
  assert.deepEqual([...records.takeDirty()], [3], 'its record alone to send')
  records.sync(tables)
  assert.deepEqual([...records.takeDirty()], [], 'written once')
  records.dispose()
})

test('a written line or sprite surface rewrites the records it was worn by alone, whatever it now draws', () => {
  const { records, tables, slots, recs } = rig({ rotation: 0, sizeAttenuation: true })
  slots.set('a', 40)
  slots.set('b', 41)
  records.sync(tables)
  records.takeDirty()
  // The line's width written to none in place: its record is no line now.
  const line = recs[1]!.material as unknown as PageSurface & { lineWidth: number }
  line.lineWidth = 0
  surfaceWritten(line)
  records.sync(tables)
  assert.deepEqual([...records.takeDirty()], [5], 'the line’s record alone')
  assert.equal(flags(records.words, 5) & RECORD_LINE, 0, 'a line no more')
  // A surface no record of the table wears: nothing.
  surfaceWritten({ version: 0, lineWidth: 2 } as unknown as PageSurface)
  records.sync(tables)
  assert.deepEqual([...records.takeDirty()], [], 'none written')
  records.dispose()
})

test("a record's slot is the cache's, read when the log names its page", () => {
  const { records, tables, slots } = rig()
  slots.set('a', 40)
  records.sync(tables)
  records.takeDirty()
  // The cache moved the page: the record holds nothing of its own, it reads the slot again there.
  slots.set('a', 80)
  records.moved(0)
  assert.equal(records.words[3 * RECORD_WORDS], 81, 'the slot the cache holds now, plus one')
  assert.ok(flags(records.words, 3) & RECORD_DRAWABLE, 'still in the pool, tested')
  assert.deepEqual([...records.takeDirty()], [3])
})

test("a record carries its cluster's own coplanar layer as the rasters lift its depth: a line's over the faces it lies on", () => {
  const { records, tables, slots } = rig()
  slots.set('a', 40)
  slots.set('b', 41)
  records.sync(tables)
  const units = (r: number) => flags(records.words, r) >>> RECORD_DEPTH_SHIFT
  assert.equal(units(5), depthLayerUnits(LINE_DEPTH_LAYER), 'the line, its layer’s depth units')
  assert.equal(units(3), 0, 'a face of layer 0, none')
  assert.ok(flags(records.words, 5) & RECORD_DRAWABLE, 'the flags under them kept')
  // The most a record lifts a hit by, which bounds the batch's measure (`rqLowest`).
  assert.equal(records.deepestUnits, depthLayerUnits(LINE_DEPTH_LAYER))
})

/** One placement of a group whose leaf, page 0, two roots replace — pages 1 (`a`) and 2 (`b`),
 *  which stand in together —: their records 2 to 4; a page given up for good is in `refused`. */
function siblingRig() {
  const slots = new Map<string, number>(),
    refused = new Set<string>()
  const record = (url: string) => ({
    url,
    depthLayer: 0,
    attributes: {},
    geometryPage: { url, vertexCount: 3, indexCount: 3, flags: 0, bytes: 64 },
    material: { version: 0, lineWidth: 0 },
  })
  const recs = [record('leaf'), record('a'), record('b')]
  const structure = {
    groupCount: 1,
    childOffsets: Int32Array.from([0, 1]),
    children: Int32Array.from([0]),
    outputOffsets: Int32Array.from([0, 2]),
    outputs: Int32Array.from([1, 2]),
    sources: Int32Array.from([-1, 0, 0]),
    owners: Int32Array.from([0, -1, -1]),
    error: new Float64Array(1),
    sphere: new Float64Array(4),
    roots: [1, 2],
  }
  const rt = {
    layout: {
      recordOf: (page: number) => recs[page],
      clusters: {
        offsetOf: (page: number) => slots.get(recs[page]?.url) ?? -1,
        refusedFlag: (page: number) => +refused.has(recs[page]?.url),
      },
      placement: { baseOfRoot: [0], packedCount: 3 },
      packedPages: recs,
    },
    vis: { geometryBlocks: new Map() },
  } as unknown as WebgpuPagesCore
  const tables = {
    views: undefined,
    treeRoot: NO_INDEX,
    placements: 1,
    recordCount: 8,
    cutLinks: [{ pageBase: 0, pageCount: 3, structure }],
    shares: [0],
    recordShift: new Uint32Array([2]),
    infoCount: 8,
    infoShift: new Uint32Array([2]),
  } as unknown as CutTables
  return { records: createRayRecords(rt), tables, slots, refused }
}

// Load at best: a ray tests the roots the pool holds once their sibling's bytes are given up.
test('a root whose sibling root was given up for good is tested; taken back, it waits for it again', () => {
  const { records, tables, slots, refused } = siblingRig()
  slots.set('a', 40)
  records.sync(tables)
  assert.equal(flags(records.words, 3) & RECORD_DRAWABLE, 0, 'its sibling may still come: it waits')
  refused.add('b')
  records.moved(2)
  assert.ok(flags(records.words, 3) & RECORD_DRAWABLE, 'given up: the rest is tested')
  assert.equal(flags(records.words, 4) & RECORD_DRAWABLE, 0, 'never the one given up')
  refused.delete('b')
  records.moved(2)
  assert.equal(flags(records.words, 3) & RECORD_DRAWABLE, 0, 'taken back: waited for again')
  // A table built while it is given up reads it so at once.
  const built = siblingRig()
  built.slots.set('a', 40)
  built.refused.add('b')
  built.records.sync(built.tables)
  assert.ok(flags(built.records.words, 3) & RECORD_DRAWABLE, 'read at the build')
})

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
  assert.equal(words.length >= 2 * RECORD_WORDS, true)
  assert.equal(records.words[0], 81, 'the first reads the new slot')
  assert.equal(records.words[RECORD_WORDS], 81, 'and so does the second, which shares it')
  records.dispose()
})
