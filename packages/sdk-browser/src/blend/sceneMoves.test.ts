// A frame whose scene moved walks what can have moved and leaves what a whole pass over the list
// would leave: the boxes of the poses that moved, bit for bit, the plan where it stands until a
// winding flips or a surface is written, and every record, sent whole as ever.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../scene/host/graph/graph.fixture.ts'
import { Matrix4 } from '../../../sdk-core/src/world/math/matrix4.ts'
import { Geometry } from '../../../sdk-core/src/world/geometry/geometry.ts'
import { Box3 } from '../../../sdk-core/src/world/math/box3.ts'
import { Vector3 } from '../../../sdk-core/src/world/math/vector3.ts'
import { surfaceOf } from '../geometry/pages/surface.ts'
import { surfaceWritten } from '../geometry/pages/surfaceWrites.ts'
import { createBlendCopyRecord } from '../geometry/cluster/blendCopyRecord.ts'
import { blendSceneOf } from './plan/plan.fixture.ts'
import { prepareWebgpuBlend } from './prepare.ts'
import { buildBlendStatics } from './statics.ts'
import { BLEND_ITEM_WORDS } from './items.ts'
import { refreshBlendScene } from './sceneRefresh.ts'
import { refreshBlendBounds, refreshBlendWorlds } from './worlds.ts'
import { noteKeyRecord, writeKeyRecords } from './keyRecords.ts'
import { orderBlendPasses } from './order/order.ts'
import { KEY_RECORD_WORDS } from './keyLayout.ts'
import { createWebgpuBlendState, type BlendGpuItem } from './state.ts'
import { createMaterialTable } from '../materials/table/materialTable.ts'
import type { WebgpuPagesRuntime } from '../frame/backend/runtime.ts'
import type { DrawSource } from '../geometry/selection/drawSource.ts'
import { fakeDevice } from '../../../../tests/kit/fakeDevice/fakeDevice.ts'

const LOCAL = Float64Array.from([-1, -1, -1, 1, 1, 1])

/** Items of `surfaces`, a page box to each but those `unboxed` names, their list refreshed whole, as
 *  a mount leaves it. */
function scene(surfaces = [G.basicSurface({ transparent: true })], count = 4, unboxed = -1) {
  const worn = surfaces.map(surfaceOf)
  const state = createWebgpuBlendState()
  const geometry = new Geometry()
  geometry.boundingBox = new Box3(new Vector3(-1, -1, -1), new Vector3(1, 1, 1))
  const copies = Array.from({ length: count }, (_, i) => {
    const copy = createBlendCopyRecord(
      { geometry } as DrawSource,
      i,
      new Matrix4().makeTranslation(i, 0, 0),
      worn[i % worn.length],
    )
    if (i !== unboxed) copy.localBox = LOCAL
    return copy
  })
  prepareWebgpuBlend(copies, state)
  const blendState = blendSceneOf(state.blendGpu)
  blendState.itemPacked = new Float32Array(count * BLEND_ITEM_WORDS)
  blendState.itemInts = new Uint32Array(blendState.itemPacked.buffer)
  blendState.itemBuffer = {} as GPUBuffer
  const gpu = fakeDevice()
  const rt = {
    blendState,
    vis: { mapLayer: new Map(), dataLayer: new Map(), materialTable: createMaterialTable() },
  } as unknown as WebgpuPagesRuntime
  refreshBlendScene(rt, gpu.device)
  writeKeyRecords(blendState)
  /** A frame's walk of the list, as `drawFrameInputs` does it. */
  const moved = () => {
    refreshBlendWorlds(blendState)
    refreshBlendScene(rt, gpu.device, true)
  }
  /** A frame that moved a row's actor and no pose: its list is walked with no walk of the poses. */
  const proxies = () => refreshBlendScene(rt, gpu.device, true)
  return { blendState, items: blendState.blendGpu, moved, proxies, gpu, worn }
}

/** Each item's box as a whole refresh computes it, on a copy: what the walk must have left. */
function wholeBoxes(items: readonly BlendGpuItem[]) {
  return items.map((item) => {
    const copy = { ...item, worldBox: new Float64Array(6) }
    refreshBlendBounds(copy)
    return copy.bounds && Array.from(copy.bounds)
  })
}
const boxes = (items: readonly BlendGpuItem[]) =>
  items.map((item) => item.bounds && Array.from(item.bounds))
const elements = (item: BlendGpuItem) => item.matrix.elements as unknown as Float64Array

test('the boxes taken again are those of the poses that moved, the others untouched', () => {
  const { items, moved, blendState } = scene()
  moved()
  writeKeyRecords(blendState)
  const untouched = items[0].bounds
  const before = Array.from(untouched!)
  elements(items[2])[12] = 9
  moved()
  assert.deepEqual(boxes(items), wholeBoxes(items))
  assert.deepEqual(Array.from(items[0].bounds!), before)
  assert.deepEqual(Array.from(blendState.keyStale), [0, 0, 1, 0], 'its record alone is marked')
})

test('a move below float32 rounding moves the box: its doubles are compared, not the GPU words', () => {
  const { items, moved, blendState, gpu } = scene()
  moved()
  writeKeyRecords(blendState)
  gpu.writes.length = 0
  const pose = elements(items[1])
  pose[12] *= 1 + 1e-13
  assert.equal(Math.fround(pose[12]), Math.fround(1))
  moved()
  assert.deepEqual(gpu.writes.length, 0, 'the GPU words stand')
  assert.equal(items[1].bounds![0], pose[12] - 1, 'the box moved')
  assert.equal(blendState.keyStale[1], 1)
})

test('a zero that turns negative is a move: its sign can reach the box', () => {
  const { items, moved, blendState } = scene()
  moved()
  writeKeyRecords(blendState)
  elements(items[1])[1] = -0
  moved()
  assert.equal(blendState.keyStale[1], 1)
})

test('a pose that goes non-finite drops the box, and a finite one brings it back', () => {
  const { items, moved } = scene()
  moved()
  const pose = elements(items[3])
  pose[13] = NaN
  moved()
  assert.equal(items[3].bounds, undefined)
  pose[13] = 0
  moved()
  assert.deepEqual(boxes(items), wholeBoxes(items))
})

test('an item read off its geometry takes its box again: its owner writes that box in place', () => {
  const { items, moved } = scene(undefined, 2, 1)
  moved()
  const box = items[1].sourceGeometry.boundingBox!
  box.max.x = 7
  moved()
  assert.equal(items[1].bounds![3], 8, 'one to the right of the origin')
  box.max.x = 1
})

test('the plan stands while no winding flipped and no surface was written, sent as if rebuilt', () => {
  const { blendState, items, moved } = scene([
    G.standardSurface({ transparent: true, side: 'front' }),
  ])
  moved()
  const { seeds, planPass } = blendState
  blendState.planMoved = false
  elements(items[0])[12] = 3
  moved()
  assert.equal(blendState.seeds, seeds, 'no walk built another')
  assert.equal(blendState.planMoved, true, 'the GPU is sent it all the same')
  assert.notEqual(blendState.planPass, planPass, 'and what a reader held since a plan is void')
})

test('a winding that flipped rebuilds the plan, its entries culling the other face', () => {
  const { blendState, items, moved } = scene([
    G.standardSurface({ transparent: true, side: 'front' }),
  ])
  moved()
  const { seeds } = blendState
  const before = Array.from(seeds)
  const pose = elements(items[1])
  pose[0] = -pose[0]
  moved()
  assert.notEqual(blendState.seeds, seeds)
  assert.notDeepEqual(Array.from(blendState.seeds), before)
  const { seeds: flipped } = blendState
  moved()
  assert.equal(blendState.seeds, flipped, 'a pose read twice is no flip')
  // Back, once the plan read the first flip: flips again, whatever the first one left.
  pose[0] = -pose[0]
  moved()
  assert.notEqual(blendState.seeds, flipped)
  assert.deepEqual(Array.from(blendState.seeds), before)
})

test('a surface written since the plan rebuilds it at the next move, whatever its summary says', () => {
  const { blendState, moved, worn } = scene()
  moved()
  const { seeds } = blendState
  worn[0].side = 'back'
  surfaceWritten(worn[0])
  assert.equal(blendState.seeds, seeds, 'nothing follows before a move')
  moved()
  assert.notEqual(blendState.seeds, seeds)
  const { seeds: replanned } = blendState
  moved()
  assert.equal(blendState.seeds, replanned, 'the write was read: the next move keeps that plan')
})

test('a surface no item wears, written, leaves the plan: the versions are the items’', () => {
  const { blendState, moved } = scene()
  moved()
  const { seeds } = blendState
  surfaceWritten(surfaceOf(G.basicSurface({ transparent: true })))
  moved()
  assert.equal(blendState.seeds, seeds)
})

test('a frame of no walk of the poses rebuilds the plan, and the next takes every box again', () => {
  const { blendState, items, moved, proxies } = scene([
    G.standardSurface({ transparent: true, side: 'front' }),
  ])
  moved()
  const { seeds } = blendState
  const pose = elements(items[1])
  const was = pose[0]
  pose[0] = -was
  proxies()
  assert.notEqual(blendState.seeds, seeds, 'as a plan always read its poses')
  assert.equal(blendState.boxPosesHeld, 0)
  const flipped = Array.from(blendState.seeds)
  // The pose is back where its box was read: its winding must not be taken as the plan's.
  pose[0] = was
  moved()
  assert.notDeepEqual(Array.from(blendState.seeds), flipped)
})

test('the own seeds come out in one order, from last frame’s or from source order', () => {
  const { blendState, items, moved } = scene([
    G.standardSurface({ transparent: true }),
    G.basicSurface({ transparent: true, blending: 'additive' }),
  ])
  orderBlendPasses(blendState, [0, 0, 5])
  const once = Array.from(blendState.ownSeeds)
  orderBlendPasses(blendState, [9, 0, 5])
  elements(items[0])[13] = 0
  moved()
  orderBlendPasses(blendState, [0, 0, 5])
  assert.deepEqual(Array.from(blendState.ownSeeds), once)
})

test('the stale records come out as every record written, the marked and the noted', () => {
  const { blendState, items, moved } = scene([G.basicSurface({ transparent: true })], 6, 5)
  moved()
  writeKeyRecords(blendState)
  elements(items[1])[12] = 5
  elements(items[5])[14] = 2
  moved()
  items[3].hidden = true
  noteKeyRecord(blendState, 3)
  const walked = Array.from(writeKeyRecords(blendState))
  assert.equal(blendState.keyStale[1], 0, 'marks spent')
  assert.equal(blendState.keyMoved.to, -1)
  elements(items[2])[12] = 6
  refreshBlendWorlds(blendState)
  const whole = Array.from(writeKeyRecords(blendState))
  assert.equal(blendState.keyStale[2], 0, 'a whole write spends them too')
  elements(items[2])[12] = 2
  assert.equal(walked.length, 6 * KEY_RECORD_WORDS)
  refreshBlendWorlds(blendState)
  assert.deepEqual(Array.from(writeKeyRecords(blendState)), walked)
  assert.notDeepEqual(whole, walked)
})

test('new statics write every record once at the next send, then the walk takes over', () => {
  const { blendState } = scene()
  assert.equal(blendState.keysAllStale, false)
  buildBlendStatics(blendState, 256)
  assert.equal(blendState.keysAllStale, true)
  assert.equal(blendState.boxPosesHeld, 0, 'and no box read at a rank holds')
  writeKeyRecords(blendState)
  assert.equal(blendState.keysAllStale, false)
})
