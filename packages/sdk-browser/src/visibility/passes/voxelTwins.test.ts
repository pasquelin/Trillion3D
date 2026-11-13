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
import {
  askVoxelTwin,
  createWebgpuVisibilityRasterPipelines,
  type VoxelTwins,
} from './pipelines.ts'
import { createWebgpuVisibilityShaders } from './shaders.ts'
import { VIS_VOXEL_VERTEX } from '../shader/visVoxelWgsl.ts'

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

/** A session's raster pipelines on `device`, through its own handle; `shown`, the voxel twins its
 *  last preparation made. */
async function session(device: GPUDevice, shown?: VoxelTwins) {
  const own = claimGpuDevice(device, deviceOwner()).device
  const shaders = await createWebgpuVisibilityShaders(own, 7)
  const { visModule, visBindGroupLayout } = shaders
  // No variant, clipping nor offsets; no surface moves its depth.
  const none = undefined
  return createWebgpuVisibilityRasterPipelines(
    own,
    visModule,
    visBindGroupLayout,
    none,
    none,
    none,
    false,
    shown,
  )
}
const turns = async () => {
  for (let turn = 0; turn < 4; turn++) await new Promise((resolve) => setImmediate(resolve))
}

test('two sessions drawing one module on one device each keep their own voxel twin', async () => {
  const { device } = fakeDevice()
  const first = await session(device)
  askVoxelTwin(first.voxelTwins, first.visPipelineFront)
  await turns()
  const twin = askVoxelTwin(first.voxelTwins, first.visPipelineFront)
  assert.ok(twin, "the first session's twin landed")
  const second = await session(device)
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

test("a session's new preparation draws the twin its last one made until its own lands", async () => {
  const { device } = fakeDevice()
  const first = await session(device)
  askVoxelTwin(first.voxelTwins, first.visPipelineFront)
  await turns()
  const twin = askVoxelTwin(first.voxelTwins, first.visPipelineFront)
  const again = await session(device, first.voxelTwins)
  assert.equal(askVoxelTwin(again.voxelTwins, again.visPipelineFront), twin, 'shown, never a hole')
  assert.equal(again.voxelTwins.landed, 0)
  await turns()
  assert.ok(askVoxelTwin(again.voxelTwins, again.visPipelineFront), 'its own drawn once landed')
  assert.equal(again.voxelTwins.landed, 1, 'counted, the slot walk recorded again')
})

test('a voxel twin the device refuses is said, its rows keeping what they drew', async (t) => {
  const warned = t.mock.method(console, 'warn', () => {})
  const { device } = fakeDevice()
  // The voxel stages alone refused, at once or later, whichever way the engine builds them.
  const voxel = (descriptor: GPURenderPipelineDescriptor) =>
    descriptor.vertex.entryPoint === VIS_VOXEL_VERTEX
  const refused = () => new GPUPipelineError('refused', { reason: 'validation' })
  const [made, madeLater] = [device.createRenderPipeline, device.createRenderPipelineAsync]
  device.createRenderPipeline = (descriptor) => {
    if (voxel(descriptor)) throw refused()
    return made.call(device, descriptor)
  }
  if (madeLater)
    device.createRenderPipelineAsync = (descriptor) =>
      voxel(descriptor) ? Promise.reject(refused()) : madeLater.call(device, descriptor)
  const raster = await session(device)
  assert.equal(askVoxelTwin(raster.voxelTwins, raster.visPipelineFront), undefined)
  await turns()
  assert.equal(askVoxelTwin(raster.voxelTwins, raster.visPipelineFront), undefined, 'none drawn')
  assert.match(String(warned.mock.calls.at(-1)?.arguments), /voxel twin refused/)
})
