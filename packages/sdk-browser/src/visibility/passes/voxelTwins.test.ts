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

/** A session's handle on `device`. */
const handleOn = (device: GPUDevice) => claimGpuDevice(device, deviceOwner()).device

/** A preparation of the session of `own`: its raster pipelines, cut at the view's plane by
 *  `clipping`; `shown`, the voxel twins of its last one. */
async function prepare(own: GPUDevice, shown?: VoxelTwins, clipping?: 'pixel') {
  const { visModule, visBindGroupLayout } = await createWebgpuVisibilityShaders(
    own,
    7,
    undefined,
    clipping,
  )
  const [variant, wpo, depthMoves] = [undefined, undefined, false]
  return createWebgpuVisibilityRasterPipelines(
    own,
    visModule,
    visBindGroupLayout,
    variant,
    clipping,
    wpo,
    depthMoves,
    shown,
  )
}
const turns = async () => {
  for (let turn = 0; turn < 4; turn++) await new Promise((resolve) => setImmediate(resolve))
}

test('two sessions drawing one module on one device each keep their own voxel twin', async () => {
  const { device } = fakeDevice()
  const first = await prepare(handleOn(device))
  askVoxelTwin(first.voxelTwins, first.visPipelineFront)
  await turns()
  const twin = askVoxelTwin(first.voxelTwins, first.visPipelineFront)
  assert.ok(twin, "the first session's twin landed")
  const second = await prepare(handleOn(device))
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

test("a session that drew voxels has its next preparation's twins made ahead, before they swap in", async () => {
  const own = handleOn(fakeDevice().device)
  const first = await prepare(own)
  askVoxelTwin(first.voxelTwins, first.visPipelineFront)
  await turns()
  const twin = askVoxelTwin(first.voxelTwins, first.visPipelineFront)
  assert.ok(twin)
  // Cut at the view's plane now: another module, another twin to compile.
  const next = await prepare(own, first.voxelTwins, 'pixel')
  const made = askVoxelTwin(next.voxelTwins, next.visPipelineFront)
  assert.ok(made, 'drawn at the first frame of the new pipelines, never a hole')
  assert.notEqual(made, twin, 'its own, cut at the plane')
  assert.equal(next.voxelTwins.landed, 0, 'none landed late')
  const none = await prepare(own, first.voxelTwins)
  assert.equal(
    askVoxelTwin(none.voxelTwins, none.visPipelineBack),
    undefined,
    'a face mode that drew none: asked',
  )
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
  const raster = await prepare(handleOn(device))
  assert.equal(askVoxelTwin(raster.voxelTwins, raster.visPipelineFront), undefined)
  await turns()
  assert.equal(askVoxelTwin(raster.voxelTwins, raster.visPipelineFront), undefined, 'none drawn')
  assert.match(String(warned.mock.calls.at(-1)?.arguments), /voxel twin refused/)
})

test("a voxel twin a closed session's compile cuts is no refusal: nothing said", async (t) => {
  const warned = t.mock.method(console, 'warn', () => {})
  const claim = claimGpuDevice(fakeDevice().device, deviceOwner())
  const raster = await prepare(claim.device)
  claim.release()
  assert.equal(askVoxelTwin(raster.voxelTwins, raster.visPipelineFront), undefined)
  await turns()
  assert.deepEqual(
    warned.mock.calls.map((call) => String(call.arguments[0])),
    [],
  )
})
