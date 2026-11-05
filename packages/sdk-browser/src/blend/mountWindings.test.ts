// A walk of the poses that ended on no plan, its list empty, says nothing of the items a mount brings
// after it: the mount's plan reads their windings itself.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../scene/host/graph/graph.fixture.ts'
import { Matrix4 } from '../../../sdk-core/src/world/math/matrix4.ts'
import { Geometry } from '../../../sdk-core/src/world/geometry/geometry.ts'
import { surfaceOf } from '../geometry/pages/surface.ts'
import { createBlendCopyRecord } from '../geometry/cluster/blendCopyRecord.ts'
import { blendSceneOf } from './plan/plan.fixture.ts'
import { prepareWebgpuBlend } from './prepare.ts'
import { buildBlendStatics } from './statics.ts'
import { BLEND_ITEM_WORDS } from './items.ts'
import { refreshBlendScene } from './sceneRefresh.ts'
import { createWebgpuBlendState } from './state.ts'
import { createMaterialTable } from '../materials/table/materialTable.ts'
import type { WebgpuPagesRuntime } from '../frame/backend/runtime.ts'
import type { DrawSource } from '../geometry/selection/drawSource.ts'
import { fakeDevice } from '../../../../tests/kit/fakeDevice/fakeDevice.ts'

test('the plan of a mount reads its items’ windings, whatever walk came before it', () => {
  const blendState = blendSceneOf([])
  blendState.itemBuffer = {} as GPUBuffer
  const gpu = fakeDevice()
  const rt = {
    blendState,
    vis: { mapLayer: new Map(), dataLayer: new Map(), materialTable: createMaterialTable() },
  } as unknown as WebgpuPagesRuntime
  refreshBlendScene(rt, gpu.device, 'moved')

  const mirrored = createBlendCopyRecord(
    { geometry: new Geometry() } as DrawSource,
    0,
    new Matrix4().makeScale(-1, 1, 1),
    surfaceOf(G.standardSurface({ transparent: true, side: 'front' })),
  )
  const prepared = createWebgpuBlendState()
  prepareWebgpuBlend([mirrored], prepared)
  blendState.blendGpu.push(...prepared.blendGpu)
  buildBlendStatics(blendState, 256)
  blendState.itemPacked = new Float32Array(BLEND_ITEM_WORDS)
  blendState.itemInts = new Uint32Array(blendState.itemPacked.buffer)
  refreshBlendScene(rt, gpu.device)
  assert.equal(blendState.planWindings[0], 1)
})

test('a mirrored item the walk skipped keeps its cull when another item’s flip rebuilds the plan', () => {
  const surface = surfaceOf(G.standardSurface({ transparent: true, side: 'front' }))
  const copy = (pose: Matrix4) => {
    const made = createBlendCopyRecord({ geometry: new Geometry() } as DrawSource, 0, pose, surface)
    made.localBox = Float64Array.from([-1, -1, -1, 1, 1, 1])
    return made
  }
  const prepared = createWebgpuBlendState()
  prepareWebgpuBlend(
    [copy(new Matrix4().makeScale(-1, 1, 1)), copy(new Matrix4().makeTranslation(3, 0, 0))],
    prepared,
  )
  const blendState = blendSceneOf(prepared.blendGpu)
  blendState.itemPacked = new Float32Array(2 * BLEND_ITEM_WORDS)
  blendState.itemInts = new Uint32Array(blendState.itemPacked.buffer)
  blendState.itemBuffer = {} as GPUBuffer
  const gpu = fakeDevice()
  const rt = {
    blendState,
    vis: { mapLayer: new Map(), dataLayer: new Map(), materialTable: createMaterialTable() },
  } as unknown as WebgpuPagesRuntime
  refreshBlendScene(rt, gpu.device)
  refreshBlendScene(rt, gpu.device, 'moved')
  const other = blendState.blendGpu[1].matrix.elements as Float64Array
  other[0] = -other[0]
  refreshBlendScene(rt, gpu.device, 'moved')
  const walked = Array.from(blendState.seeds)
  assert.deepEqual(Array.from(blendState.planWindings.subarray(0, 2)), [1, 1])
  refreshBlendScene(rt, gpu.device)
  assert.deepEqual(walked, Array.from(blendState.seeds), 'what a plan reading every pose builds')
})
