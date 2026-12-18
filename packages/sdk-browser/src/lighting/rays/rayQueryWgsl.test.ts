// The ray query's shipped WGSL run as JavaScript (`shaderRun`): a ray's filter admits the placements
// its sorted list names, or every other one, as its include bit asks; the deformation index answers
// each deformed page with its results' word and its cluster's base, and zeros for any other, and is
// made of the records the frame's decode wrote alone; the trace
// reads the cut's nodes, frame words, worlds and placement tree in the culling's record tables, at
// the culling's bindings, beside four storage buffers of its own whatever the world's size (the query, the geometry
// pool's words, the float pool, the placements' records); of two surfaces of one plane, a ray names the one the image
// shows, its cluster's own coplanar layer added to its placement's as the rasters add them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { RAY_QUERY_WGSL } from './rayQueryWgsl.ts'
import { depthLayerUnits, LINE_DEPTH_LAYER } from '../../../../sdk-core/src/lod/depthLayer.ts'
import { PLACEMENT_LAYER_SHIFT } from '../../geometry/dag/info/placementInfoLayout.ts'
import { RECORD_DEPTH_SHIFT, RECORD_DRAWABLE, RECORD_LINE } from './rayRecords.ts'
import { dagBindingOf } from '../../geometry/dag/shader/bindings.fixture.ts'
import { FILTER_INCLUDE, RAY_RECORD, writeRay } from './rayRecord.ts'
import { DEFORM_INDEX_SHADER, DEFORM_SLOT_WORDS } from './deformIndexWgsl.ts'
import { VIS_HW, VIS_SW } from '../../geometry/dag/visible/layout.fixture.ts'
import { spliceAll } from '../../../../math/src/sequence/lists.ts'

const params = { filterWord: 10, hashWord: 32, hashMask: 15 }
const query = new Array<number>(128).fill(0)
const run = shaderRun<{
  rqAdmits(w: number, first: number, word: number): boolean
  deformedOf(page: number): number[]
  deformSlot(page: number): number
}>(RAY_QUERY_WGSL, ['rqAdmits', 'deformedOf', 'deformSlot', 'mixWord'], {
  params,
  query,
})

test('a filter admits its listed placements, or all others, as its include bit asks', () => {
  const listed = [2, 5, 9, 11]
  spliceAll(query, params.filterWord + 3, listed.length, listed)
  for (let w = 0; w < 14; w++) {
    const named = listed.includes(w)
    assert.equal(run.rqAdmits(w, 3, (listed.length | FILTER_INCLUDE) >>> 0), named, `${w} met`)
    assert.equal(run.rqAdmits(w, 3, listed.length), !named, `${w} passed by`)
  }
  assert.equal(run.rqAdmits(4, 3, 0), true, 'an empty list passes nothing by')
  assert.equal(run.rqAdmits(4, 3, FILTER_INCLUDE), false, 'and meets nothing when it includes')
})

test('the deformation index answers each deformed page, and zeros for any other', () => {
  // The index as the indexing kernel leaves it: from the page's slot (`deformSlot`, the word hash
  // both kernels call) on, the first free slot.
  const slots = params.hashMask + 1,
    deformed = new Map([
      [7, [101, 5]],
      [23, [202, 0]],
      [39, [303, 9]],
      [1, [404, 2]],
    ])
  query.fill(0, params.hashWord, params.hashWord + DEFORM_SLOT_WORDS * slots)
  for (const [page, words] of deformed) {
    let slot = run.deformSlot(page)
    while (query[params.hashWord + DEFORM_SLOT_WORDS * slot]) slot = (slot + 1) & params.hashMask
    const at = params.hashWord + DEFORM_SLOT_WORDS * slot
    spliceAll(query, at, 3, [page + 1, ...words])
  }
  for (const [page, words] of deformed) assert.deepEqual([...run.deformedOf(page)], words)
  assert.deepEqual([...run.deformedOf(8)], [0, 0], 'a page nothing deformed')
})

test("the deformation index reads the records the decode wrote: the software ones from the table's bottom, the hardware ones from its top", () => {
  // Room for ten records, three software and two hardware ones: 0 to 2 and 8 to 9.
  const visible = new Array<number>(16).fill(0)
  const written = (counts: [number, number], rows = 10) => {
    visible[VIS_SW] = counts[0]
    visible[VIS_HW] = counts[1]
    const { clusterWritten } = shaderRun<{ clusterWritten(i: number): boolean }>(
      DEFORM_INDEX_SHADER,
      ['clusterWritten'],
      { params: { rows }, visible },
    )
    return Array.from({ length: rows }, (_, i) => clusterWritten(i))
  }
  const only = (...at: number[]) => Array.from({ length: 10 }, (_, i) => at.includes(i))
  assert.deepEqual(written([3, 2]), only(0, 1, 2, 8, 9))
  assert.deepEqual(written([0, 0]), only(), 'an empty list holds none of the table')
  // Counted past the room too: the software ones take what there is, the hardware ones the rest.
  assert.deepEqual(written([99, 4]), only(0, 1, 2, 3, 4, 5, 6, 7, 8, 9))
  assert.deepEqual(written([6, 99]), only(0, 1, 2, 3, 4, 5, 6, 7, 8, 9))
})

test("the trace reads the cut's record tables at the culling's bindings, whatever the world", () => {
  // One text whatever the world's size: no node part, no range of frame words.
  assert.equal(RAY_QUERY_WGSL.match(/var<storage/g)?.length, 4)
  const tables = [
    ...RAY_QUERY_WGSL.matchAll(/@group\(0\) @binding\((\d+)\) var (\w+):texture_2d_array<u32>/g),
  ]
  const bound = Object.fromEntries(tables.map(([, binding, name]) => [name, Number(binding)]))
  const culling = dagBindingOf()
  assert.deepEqual(bound, {
    nodes: culling.nodes,
    worlds: culling.worlds,
    frames: culling.frames,
    tree: culling.tree,
  })
  assert.ok(!/memberWord/.test(RAY_QUERY_WGSL), 'no copied member order')
})

test('a ray carries the cone a pointer’s pixels open, read as written; a node’s box grows by it', () => {
  const words = new Uint32Array(RAY_RECORD.words),
    floats = new Float32Array(words.buffer)
  writeRay(words, floats, 0, {
    ...{ origin: [1, 2, 3], direction: [0, 0, -1], reach: 50, lineReach: 0.25, lineSlope: 0.125 },
    ...{ filterFirst: 0, filterCount: 0, include: false },
  })
  const record = [...words]
  const trace = shaderRun<{
    rqRay(k: number): { reach: number; lineReach: number; lineSlope: number }
    rqBox(n: number, reach: number, cone: number[]): { low: number[]; high: number[] }
  }>(RAY_QUERY_WGSL, ['rqRay', 'rqBox'], {
    params: { rayWord: 0 },
    query: record,
    nodesLow: () => [1, -1, 0],
    nodesHigh: () => [3, 1, 0],
  })
  const ray = trace.rqRay(0)
  assert.deepEqual([ray.reach, ray.lineReach, ray.lineSlope], [50, 0.25, 0.125])
  // From the origin, the farthest corner (3, 1, 0) lies √10 away: grown by 0.5 + 0.1 · √10.
  const box = trace.rqBox(0, 0.5, [0, 0, 0, 0.1])
  const grow = 0.5 + 0.1 * Math.sqrt(10)
  assert.ok(Math.abs(box.low[0]! - (1 - grow)) < 1e-6 && Math.abs(box.high[1]! - (1 + grow)) < 1e-6)
  // The world tree's cells by the same rule: `rayQueryWalk.test.ts`.
})

test('a ray carries the view its sprites face, taken to its origin; none, zeros', () => {
  const words = new Uint32Array(RAY_RECORD.words),
    floats = new Float32Array(words.buffer)
  // A view-projection, column-major, whose translation column moves as the origin is taken off it.
  const facing = [2, 0, 0, 0, 0, 3, 0, 0, 0, 0, 0, -1, 0.5, 0.25, 1, 4]
  const ray = {
    ...{ origin: [10, 20, 30] as const, direction: [0, 0, -1] as const, reach: 50 },
    ...{ lineReach: 0, lineSlope: 0, filterFirst: 0, filterCount: 0, include: false },
  }
  writeRay(words, floats, 0, { ...ray, facing })
  const read = (record: Uint32Array) =>
    shaderRun<{ rqRay(k: number): { facing: { m: number[] } } }>(RAY_QUERY_WGSL, ['rqRay'], {
      params: { rayWord: 0 },
      query: [...record],
    }).rqRay(0).facing.m
  // The facing at the origin: its last column the view's of the point (10, 20, 30).
  assert.deepEqual(read(words), [2, 0, 0, 0, 0, 3, 0, 0, 0, 0, 0, -1, 20.5, 60.25, 1, -26])
  writeRay(words, floats, 0, ray)
  assert.deepEqual(read(words), new Array(16).fill(0), 'no view: no sprite is met')
})

test('of a face and a line drawn over it in one plane, a ray names the line whichever it meets first', () => {
  // Two placements on the deepest layer held, 1: a face's cluster, and a line's, whose record carries
  // its own layer (`LINE_DEPTH_LAYER`) — the rasters draw it one layer over the face. Both are met 8
  // along, as two surfaces of one plane are to rounding.
  const lineUnits = depthLayerUnits(LINE_DEPTH_LAYER)
  const lineFlags = RECORD_DRAWABLE | RECORD_LINE | (lineUnits << RECORD_DEPTH_SHIFT)
  const placed = { switches: 1 << PLACEMENT_LAYER_SHIFT }
  type Hit = { distance: number; lift: number; placement: number; found: boolean }
  const { rqPage } = shaderRun<{ rqPage(...args: unknown[]): Hit }>(RAY_QUERY_WGSL, ['rqPage'], {
    // The most a hit of the batch is lifted by: the line's own layer over its placement's.
    params: { recordWord: 0, liftUnits: lineUnits + depthLayerUnits(1) },
    // Record 0 the face's, record 1 the line's: each in the pool, one quad.
    query: [1, RECORD_DRAWABLE, 0, 3, 0, 1, lineFlags >>> 0, 0, 3, 0],
    rqPlacements: [placed, placed],
    deformedOf: () => [0, 0],
    pageHeaderFor: () => ({}),
    pageTriangle: () => 0,
    pageTrianglePositions: () => [
      [0, 0, 0],
      [1, 0, 0],
      [0, 1, 0],
    ],
    rayTriangleHit: () => [8, 0, 0, 1],
    raySegmentDistance: () => 8,
    faceNormal: () => [0, 0, 1],
  })
  const none: Hit = { distance: 50, lift: 1, placement: 0, found: false }
  // Placement `w`'s one cluster — page and record `w` — met after `best`.
  const meet = (w: number, best: Hit) =>
    rqPage({ origin: [0, 0, 5], direction: [0, 0, -1] }, 0.5, 0, w, w, w, best)
  for (const first of [0, 1]) {
    const hit = meet(1 - first, meet(first, none))
    assert.equal(hit.placement, 1, `the line, the ${first ? 'line' : 'face'} met first`)
    assert.equal(hit.distance / hit.lift, 8, 'its own distance answered')
  }
})
