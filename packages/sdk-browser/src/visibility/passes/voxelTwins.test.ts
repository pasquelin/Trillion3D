// A voxel twin is its session's own (`VoxelTwins`): the pipeline it twins is the device's, which
// every session drawing the same module shares, and the twin reads the session's clipping and
// surfaces — it goes with the session, and another session never takes it away.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { deviceOwner } from '../../../../../tests/kit/fakeDevice/fakeWebgpuDevice.ts'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { claimGpuDevice } from '../../gpu/core/deviceOwners.ts'
import { graphRastersOf } from '../../materials/graph/graphRasters.ts'
import { voxelWpo } from '../shader/wpoSets.ts'
import { askVoxelTwin, createWebgpuVisibilityRasterPipelines } from './pipelines.ts'
import { createWebgpuVisibilityShaders } from './shaders.ts'

test("a session's voxel recipes go with it, though the pipeline they twin is the device's", async () => {
  const kit = fakeDevice()
  const { pipeline, surfaces } = await (async () => {
    const g = material.graph('surface')
    g.output('baseColor', g.constant(1, 0, 0))
    g.output('worldPositionOffset', g.multiply(g.time(), g.constant(1, 0, 0)))
    const wpo = voxelWpo(graphRastersOf([{ graph: g }]))
    const raster = await createWebgpuVisibilityRasterPipelines(
      kit.device,
      {} as GPUShaderModule,
      {} as GPUBindGroupLayout,
      undefined,
      undefined,
      wpo,
    )
    // The device keeps the pipeline for the next session; the session's state goes.
    return { pipeline: raster.visPipelineFront, surfaces: new WeakRef(wpo) }
  })()
  assert.ok(await collectUntil(() => !surfaces.deref()), "its surfaces' offsets let go")
  assert.ok(pipeline, 'the pipeline itself kept')
})

test('two sessions drawing one module on one device each keep their own voxel twin', async () => {
  const { device } = fakeDevice()
  const session = async () => {
    const own = claimGpuDevice(device, deviceOwner()).device
    const shaders = await createWebgpuVisibilityShaders(own, 7)
    return createWebgpuVisibilityRasterPipelines(own, shaders.visModule, shaders.visBindGroupLayout)
  }
  const turns = async () => {
    for (let turn = 0; turn < 4; turn++) await new Promise((resolve) => setImmediate(resolve))
  }
  const first = await session()
  askVoxelTwin(first.voxelTwins, first.visPipelineFront)
  await turns()
  const twin = askVoxelTwin(first.voxelTwins, first.visPipelineFront)
  assert.ok(twin, "the first session's twin landed")
  const second = await session()
  assert.equal(second.visPipelineFront, first.visPipelineFront, "the device's one pipeline")
  assert.equal(
    askVoxelTwin(first.voxelTwins, first.visPipelineFront),
    twin,
    'the first keeps its twin',
  )
  assert.equal(
    askVoxelTwin(second.voxelTwins, second.visPipelineFront),
    undefined,
    'the second asks its own',
  )
  await turns()
  assert.ok(
    askVoxelTwin(second.voxelTwins, second.visPipelineFront),
    'and draws with it once landed',
  )
})
