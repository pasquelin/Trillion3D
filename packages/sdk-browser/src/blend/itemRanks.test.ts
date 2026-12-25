// The transparent pass at a compaction of the session's ranks (`itemRanks.ts`): the items let go for
// good leave it and their copies the session's list — a copy still waiting to join kept —, those that
// stay take the first ranks in their order, the counts and the draw list follow them, the table is
// the one an open of them makes, its rows written again into the compaction's buffers, and every
// corner of the occlusion test is derived again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createWebgpuBlendState, type BlendGpuItem } from './state.ts'
import { createTransparentTable } from './transparent/table.ts'
import type { BlendCopy } from '../geometry/cluster/blendCopyContract.ts'
import { renumberHeld, renumberingOf } from '../placement/ranks/rankMap.ts'
import { followItemRanks, followDrawnItems, holdItemRanks } from './itemRanks.ts'
import { IDLE_KEEP_IMAGES } from '../gpu/core/idleKeep.ts'
import * as G from '../scene/host/graph/graph.fixture.ts'
import { Matrix4 } from '../../../sdk-core/src/world/math/matrix4.ts'
import { Geometry } from '../../../sdk-core/src/world/geometry/geometry.ts'
import { surfaceOf } from '../geometry/pages/surface.ts'
import { blendSceneWithRecords } from './plan/plan.fixture.ts'
import { createMaterialTable } from '../materials/table/materialTable.ts'
import { appendAll } from '../../../math/src/sequence/lists.ts'

test('the items let go leave the pass and their copies the list, those that stay at the first ranks', () => {
  const blendState = createWebgpuBlendState()
  const copies = [0, 1, 2, 3].map((k) => ({ renderOrder: k }) as unknown as BlendCopy)
  // The first parked by a class move, the second let go for good, the third transmissive; the last
  // copy waits to join.
  const items = [0, 1, 2].map(
    (k) =>
      ({
        copy: copies[k],
        surface: {},
        retired: k < 2,
        left: k === 1 || undefined,
        transmissive: k === 2,
      }) as unknown as BlendGpuItem,
  )
  appendAll(blendState.blendGpu, items)
  appendAll(blendState.visibleBlend, items)
  Object.assign(blendState, { retiredItems: 2, transmissive: 1, occlusionEpoch: 3 })
  blendState.table = createTransparentTable([], [], items)
  let rewritten = 0
  blendState.compaction = { rewrite: () => void rewritten++ } as never
  const layout = {},
    setup = { blendCopies: [...copies] }
  holdItemRanks({ layout, blendState, setup, vis: {} } as never)
  const none = renumberingOf(0, () => true)
  renumberHeld(layout, { roots: none, packed: none, items: renumberingOf(3, (old) => old !== 1) })
  assert.deepEqual(blendState.blendGpu, [items[0], items[2]])
  assert.deepEqual(blendState.visibleBlend, [items[0], items[2]], 'the draw list with them')
  assert.deepEqual(setup.blendCopies, [copies[0], copies[2], copies[3]], 'the waiting copy kept')
  assert.deepEqual([blendState.retiredItems, blendState.transmissive], [1, 1])
  assert.deepEqual(blendState.table.pagedItems, [items[0], items[2]])
  assert.equal(rewritten, 1, 'the table’s rows written again')
  assert.equal(blendState.occlusionEpoch, -1, 'every corner derived again')
  assert.equal(blendState.blendIndex.revision, 1, 'the index by node made again')
})

/** A pass whose one item, a layer that marks its responsiveness, is retired: it holds the scene buffers `held` (a field of its state,
 *  the name `destroyed` lists it under). */
function retiredPass(held: Record<string, string>) {
  const surface = G.basicSurface({
    ...{ transparent: true, translucencyPass: 'beforeDepthOfField', responsive: 'full' },
  })
  const item = {
    ...{ surface: surfaceOf(surface), retired: true, count: 3, flags: 1, matrix: new Matrix4() },
    ...{ sourceGeometry: new Geometry(), bounds: new Float64Array([0, 0, 0, 1, 1, 1]) },
  } as unknown as BlendGpuItem
  const blendState = blendSceneWithRecords([item])
  const destroyed: string[] = []
  Object.assign(blendState, { retiredItems: 1 })
  for (const [field, name] of Object.entries(held))
    Object.assign(blendState, { [field]: { destroy: () => void destroyed.push(name) } })
  const vis = { mapLayer: new Map(), dataLayer: new Map(), materialTable: createMaterialTable() }
  const run = { gate: { movedInPlace() {} }, frame: 7 }
  const layout = { clusters: { infoEpoch: 0 } }
  return {
    blendState,
    destroyed,
    /** `count` images entered, the first the next one. */
    enter(count: number) {
      for (let at = 0; at < count; at++, run.frame++) followDrawnItems(this.rt, {} as GPUDevice)
    },
    rt: { blendState, gpu: { device: {} }, vis, run, layout } as never,
  }
}

// A compaction that keeps only parked items — generations a removal parked for their source's move
// back, which no image draws — held a whole set of the pass's scene buffers for them: the content
// churn proof found it staying from the second compaction on (#1679). They are let go, and noted.
test('a compaction that keeps parked items alone lets the scene buffers go until one is drawn again', () => {
  const { blendState, destroyed, rt } = retiredPass({
    itemBuffer: 'items',
    viewBuffer: 'view',
    reducedBuffer: 'reduced',
  })
  followItemRanks(
    rt,
    renumberingOf(2, (old) => old === 0),
  )
  assert.deepEqual(destroyed.sort(), ['items', 'reduced', 'view'], 'the set given back')
  assert.equal(blendState.itemBuffer, undefined)
  assert.equal(blendState.parkedUnmounted, true, 'noted for the move back')
  // Still parked: nothing mounted.
  followDrawnItems(rt, {} as GPUDevice)
  assert.equal(blendState.parkedUnmounted, true)
})

// Every transparent of a round taken away leaves its items retired, their ranks held till a
// compaction: the scene buffers stayed held for them, a whole set no image draws (#1679).
test('the scene buffers are let go once every item standing stayed retired for the images a resource is kept, and mounted again for none still retired', () => {
  const pass = retiredPass({ itemBuffer: 'items', viewBuffer: 'view' })
  const { blendState, destroyed } = pass
  pass.enter(IDLE_KEEP_IMAGES)
  assert.deepEqual(destroyed, [], 'kept a short pause')
  pass.enter(1)
  assert.deepEqual(destroyed.sort(), ['items', 'view'])
  // What the programs are compiled for reads the retired item still: built for none, its move back held an image on a compile.
  assert.equal(blendState.responsive, true)
  assert.equal(blendState.parkedUnmounted, true)
  // Nothing more while none is drawn.
  pass.enter(2 * IDLE_KEEP_IMAGES)
  assert.deepEqual(destroyed.length, 2)
})

// The one transparent's material turned opaque and back in a loop: each turn made the pass's buffers again, which develop kept (#1679).
test('an item that goes opaque and back keeps every scene buffer, however often', () => {
  const pass = retiredPass({ itemBuffer: 'items', viewBuffer: 'view' })
  const { blendState, destroyed } = pass
  const { itemBuffer } = blendState
  for (let turn = 0; turn < 6; turn++) {
    blendState.retiredItems = 1
    pass.enter(IDLE_KEEP_IMAGES / 2)
    blendState.retiredItems = 0
    pass.enter(1)
  }
  assert.deepEqual([destroyed, blendState.itemBuffer === itemBuffer], [[], true])
})

// The page's one water removed: its buffers let go after a pause, then a compaction takes the item out of the list (#1679).
test('a compaction that empties the pass once its buffers are let go lets the lists of what it drew go too', () => {
  const pass = retiredPass({ itemBuffer: 'items' })
  const { blendState, rt } = pass
  pass.enter(IDLE_KEEP_IMAGES + 1)
  assert.equal(blendState.itemBuffer, undefined)
  blendState.waterItems.push(blendState.blendGpu[0])
  blendState.blendGpu.length = 0
  blendState.retiredItems = 0
  followItemRanks(
    rt,
    renumberingOf(1, () => false),
  )
  assert.deepEqual(blendState.waterItems, [], 'the water removed held no more')
  assert.equal(blendState.responsive, false)
  assert.equal(blendState.parkedUnmounted, false)
})
