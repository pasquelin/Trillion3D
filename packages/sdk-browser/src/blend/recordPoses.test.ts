// A frame whose scene moved writes the transparent records' poses alone (`refreshBlendScene`): the
// sixteen words of each item whose matrix moved, sent as one span, every other word as it was;
// nothing when no pose moved, nor when a material's values were written since — a record holds
// none of them, its surface's record in the material table does. A copy of a model's instances
// whose random number or fade group moved, or a new table of the groups, writes its item's two words
// of them (`writeItemCopy`), sent as its record's span.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../scene/host/graph/graph.fixture.ts'
import { Matrix4 } from '../../../sdk-core/src/world/math/matrix4.ts'
import { Geometry } from '../../../sdk-core/src/world/geometry/geometry.ts'
import { surfaceOf } from '../geometry/pages/surface.ts'
import { blendSceneWithRecords } from './plan/plan.fixture.ts'
import { BLEND_ITEM_WORDS, NO_PLACEMENT, blendItemWords } from './items.ts'
import { refreshBlendScene } from './sceneRefresh.ts'
import { refreshWebgpuMaterials } from '../frame/io/refreshMaterials.ts'
import { createMaterialTable } from '../materials/table/materialTable.ts'
import type { BlendGpuItem } from './state.ts'
import type { WebgpuPagesRuntime } from '../frame/backend/runtime.ts'
import { fakeDevice } from '../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { createPlacementRows } from '../placement/rows/rows.ts'
import { seatInstanceData } from '../session/world/models/copySeat.ts'
import { families } from '../session/host/families.ts'

const RECORD = BLEND_ITEM_WORDS * 4

/** Four unpaged items in a row, their records allocated as `prepareBlendResources` does, and the
 *  spans the queue is sent (`fakeDevice`). */
function scene(words = BLEND_ITEM_WORDS) {
  const matrices = [0, 1, 2, 3].map((i) => new Matrix4().makeTranslation(i, 0, 0))
  const items = matrices.map(
    (matrix, i) =>
      ({
        surface: surfaceOf(G.basicSurface({ transparent: true })),
        count: 3,
        flags: 1,
        matrix,
        sourceGeometry: new Geometry(),
        bounds: new Float64Array([i, 0, 0, i + 1, 1, 1]),
      }) as unknown as BlendGpuItem,
  )
  const blendState = blendSceneWithRecords(items, words)
  const gpu = fakeDevice()
  const rt = {
    blendState,
    vis: {
      mapLayer: new Map(),
      dataLayer: new Map(),
      materialTable: createMaterialTable(),
      drawsCopies: false,
    },
    gpu: {},
    layout: { clusters: { infoEpoch: 0 } },
    run: { gate: { movedInPlace() {} } },
  } as unknown as WebgpuPagesRuntime
  /** The spans the queue was sent since the last `clear`. */
  const writes = {
    spans: () => gpu.writes.map(({ offset, size }) => ({ offset, size })),
    clear: () => void (gpu.writes.length = 0),
  }
  return { matrices, items, blendState, writes, device: gpu.device, rt }
}

test('a moved pose sends its sixteen words alone, a material written since no record', () => {
  const { matrices, items, blendState, writes, device, rt } = scene()
  refreshBlendScene(rt, device)
  assert.deepEqual(writes.spans(), [{ offset: 0, size: items.length * RECORD }])
  const whole = blendState.itemPacked.slice()
  writes.clear()
  refreshBlendScene(rt, device, 'proxies')
  assert.deepEqual(writes.spans(), [], 'no pose moved: nothing is sent')
  matrices[1].makeTranslation(5, 1, 0)
  matrices[2].makeTranslation(7, 0, 2)
  refreshBlendScene(rt, device, 'proxies')
  assert.deepEqual(writes.spans(), [{ offset: RECORD, size: 2 * RECORD }])
  for (let i = 0; i < items.length; i++) {
    const record = blendState.itemPacked.subarray(i * BLEND_ITEM_WORDS, (i + 1) * BLEND_ITEM_WORDS)
    const pose = Array.from(matrices[i].elements, (x) => Math.fround(x))
    assert.deepEqual(Array.from(record.subarray(0, 16)), pose)
    assert.deepEqual(
      Array.from(record.subarray(16)),
      Array.from(whole.subarray(i * BLEND_ITEM_WORDS + 16, (i + 1) * BLEND_ITEM_WORDS)),
      `item ${i}: the rest of its record as it was`,
    )
  }
  writes.clear()
  // A values edit: its surface's record alone is written (`../materials/table/materialTable.ts`).
  items[2].surface.baseColor = [0, 0.5, 1]
  items[2].surface.version++
  refreshWebgpuMaterials(rt, true)
  refreshBlendScene(rt, device, 'proxies')
  assert.deepEqual(writes.spans(), [], 'no item record')
})

test('a copy’s random number or fade group moved, or the groups’ table, writes its item’s words of them in the copies’ records', () => {
  const COPY = blendItemWords(true)
  const { items, blendState, writes, device, rt } = scene(COPY)
  const rows = createPlacementRows(2)
  seatInstanceData(rows, 1, 0.3, 2)
  items[1].placement = { rows, index: 1 }
  items[3].placement = { rows, index: 0 }
  const table = Uint32Array.of(0, 7, 0x1234_5678)
  blendState.copyFades = table
  refreshBlendScene(rt, device)
  assert.equal(rt.vis.drawsCopies, true, 'an item of a copy: the session draws copies')
  // The copies' record: the random number in word 28, the fade group's word in word 29, past the
  // plain record's 28 words (word 23 is the item's placement, `itemRecord.test.ts`).
  const words = (i: number) => [
    blendState.itemPacked[i * COPY + 28],
    blendState.itemInts[i * COPY + 29],
  ]
  const record = COPY * 4
  assert.deepEqual([0, 1, 2, 3].map(words), [
    [0, 0],
    // The column's single precision, as the record's.
    [Math.fround(0.3), 0x1234_5678],
    [0, 0],
    [0, 0],
  ])
  writes.clear()
  refreshBlendScene(rt, device, 'proxies')
  assert.deepEqual(writes.spans(), [], 'nothing moved')
  seatInstanceData(rows, 1, 0.5, 1)
  refreshBlendScene(rt, device, 'proxies')
  assert.deepEqual(writes.spans(), [{ offset: record, size: record }])
  assert.deepEqual(words(1), [0.5, 7])
  writes.clear()
  // Its random number alone moved: written all the same.
  seatInstanceData(rows, 1, 0.75, 1)
  refreshBlendScene(rt, device, 'proxies')
  assert.deepEqual(writes.spans(), [{ offset: record, size: record }], 'the number alone')
  assert.deepEqual(words(1), [0.75, 7])
  writes.clear()
  blendState.copyFades = Uint32Array.of(0, 9)
  refreshBlendScene(rt, device, 'proxies')
  assert.deepEqual(writes.spans(), [{ offset: record, size: record }], 'a new table')
  assert.deepEqual(words(1), [0.75, 9])
})

test('a copy whose fade went measures its offset to its object’s centre again, as its whole record does', () => {
  const COPY = blendItemWords(true)
  const { items, blendState, device, rt } = scene(COPY)
  blendState.copyFades = Uint32Array.of(0, 7)
  const rows = createPlacementRows(2)
  seatInstanceData(rows, 1, 0.3, 0)
  items[1].placement = { rows, index: 1 }
  refreshBlendScene(rt, device)
  // The copies' record: the centre in words 24 to 26.
  const centreOf = () => Array.from(blendState.itemPacked.subarray(COPY + 24, COPY + 27))
  const own = centreOf()
  seatInstanceData(rows, 1, 0.3, 1, [5, 6, 7])
  refreshBlendScene(rt, device, 'proxies')
  assert.deepEqual(centreOf(), [5, 6, 7], 'its whole copy’s while it fades')
  seatInstanceData(rows, 1, 0.3, 0)
  refreshBlendScene(rt, device, 'proxies')
  assert.deepEqual(centreOf(), own, 'its object’s once its fade went')
})

test('a session whose first copy is translucent writes its copy’s words at its first whole write', async () => {
  await families.modelCopies.load()
  const COPY = blendItemWords(true)
  const { items, blendState, device, rt } = scene(COPY)
  Object.assign(rt, { context: {} })
  const rows = createPlacementRows(2)
  seatInstanceData(rows, 1, 0.3, 0)
  items[1].placement = { rows, index: 1 }
  refreshBlendScene(rt, device)
  assert.equal(rt.vis.drawsCopies, true)
  assert.ok(blendState.copyFades, 'the groups’ table taken in the same write')
  assert.equal(blendState.itemPacked[COPY + 28], Math.fround(0.3), 'its random number, at once')
})

test('records of 28 words — programs whose graphs read no copy — carry no copy word, whatever the table', () => {
  const { items, blendState, writes, device, rt } = scene()
  const rows = createPlacementRows(2)
  seatInstanceData(rows, 1, 0.3, 2)
  items[1].placement = { rows, index: 1 }
  blendState.copyFades = Uint32Array.of(0, 7, 0x1234_5678)
  refreshBlendScene(rt, device)
  assert.equal(blendState.itemPacked.length, 4 * BLEND_ITEM_WORDS)
  // No word of the record is free for a copy's: word 23 holds its placement, none here.
  assert.equal(blendState.itemInts[BLEND_ITEM_WORDS + 23], NO_PLACEMENT, 'its placement alone')
  writes.clear()
  seatInstanceData(rows, 1, 0.5, 1)
  refreshBlendScene(rt, device, 'proxies')
  assert.deepEqual(writes.spans(), [], 'a copy moved: no word of its own to write')
})

// A see-through surface moved by itself stamps the image (`posesMovedAt`, `unposed`), which the
// velocity stage tells the reflections' front surface by (`layerMovers`, #1598). Mutants, each red
// here: the stamp of a moved pose dropped, or given a sky surface; the whole write's stamp dropped;
// the records' deformation word not read (`namesWord` returning false), or not kept (`unposed`).
test('an item whose pose moved stamps the image, as records written whole do; no pose moved, a sky surface’s, none; a deformed item is told apart', () => {
  const { matrices, items, blendState, device, rt } = scene()
  const run = rt.run as unknown as { frame: number }
  // The first item's placement is deformed: its record names a deformation (`ITEM.deform`).
  const deformation = {
    wordOfWorld: (world: object) => (world === matrices[0] ? 5 : 0),
    rankOfWorld: (_: object, none: number) => none,
  }
  Object.assign(rt.vis, { deformation })
  run.frame = 7
  refreshBlendScene(rt, device)
  assert.equal(blendState.posesMovedAt, 7, 'records written whole')
  assert.equal(blendState.unposed, true, 'a deformed item')
  assert.equal(blendState.deformed, true)
  run.frame = 8
  refreshBlendScene(rt, device, 'proxies')
  assert.equal(blendState.posesMovedAt, 7, 'no pose moved')
  run.frame = 9
  matrices[1].makeTranslation(5, 1, 0)
  refreshBlendScene(rt, device, 'proxies')
  assert.equal(blendState.posesMovedAt, 9, 'a pose moved')
  // A sky surface is a layer of none: its pose moves no see-through surface.
  run.frame = 10
  items[3].surface.sky = true
  matrices[3].makeTranslation(0, 9, 0)
  refreshBlendScene(rt, device, 'proxies')
  assert.equal(blendState.posesMovedAt, 9, 'a sky surface')
  // No item deformed: none told apart.
  Object.assign(rt.vis, { deformation: undefined })
  items[3].surface.sky = false
  refreshBlendScene(rt, device)
  assert.equal(blendState.unposed, false)
  assert.equal(blendState.deformed, false)
})
