// A session's visibility raster is its own (`VisRaster`): the pipelines it draws with are the
// device's, which every session drawing the same module shares, and kept only while a session's
// raster holds them; its twins read the session's clipping and surfaces — they go with the
// session, another session never takes them away, and a voxel twin is prepared as any pipeline.
import '../../materials/graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { deviceOwner } from '../../../../../tests/kit/fakeDevice/fakeWebgpuDevice.ts'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { claimGpuDevice } from '../../gpu/core/deviceOwners.ts'
import { releasePipelines } from '../../gpu/core/pipelineCache.ts'
import { takeRefusals } from '../../lighting/deferred/compileLedger.ts'
import { graphRastersOf } from '../../materials/graph/graphRasters.ts'
import { voxelWpo } from '../shader/wpoSets.ts'
import {
  createWebgpuVisibilityRasterPipelines,
  voxelTwinComing,
  voxelTwinOf,
  type VisRaster,
} from './pipelines.ts'
import { createWebgpuVisibilityShaders } from './shaders.ts'
import { VIS_VOXEL_VERTEX } from '../shader/visVoxelWgsl.ts'

/** A session's handle on `device`. */
const handleOn = (device: GPUDevice) => claimGpuDevice(device, deviceOwner()).device

/** A preparation of the session of `own`: its raster pipelines, cut at the view's plane by
 *  `clipping`; `shown`, the raster of its last one. */
async function prepare(own: GPUDevice, shown?: VisRaster, clipping?: 'pixel') {
  const shaders = await createWebgpuVisibilityShaders(own, 7, undefined, clipping)
  return createWebgpuVisibilityRasterPipelines(own, shaders.visModule, shaders.visBindGroupLayout, {
    clipping,
    shown,
  })
}
const turns = async () => {
  for (let turn = 0; turn < 4; turn++) await new Promise((resolve) => setImmediate(resolve))
}

test("a session's raster goes with it, though the pipelines it draws with are the device's", async () => {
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
      { wpo },
    )
    // The device keeps the pipeline for the next session; the session's state goes.
    return { pipeline: raster.visPipelineFront, surfaces: new WeakRef(wpo) }
  })()
  assert.ok(await collectUntil(() => !surfaces.deref()), "its surfaces' offsets let go")
  assert.ok(pipeline, 'the pipeline itself kept')
})

test("a raster let go lets its pipelines go from the device's cache: kept only while one holds them", async () => {
  const { device } = fakeDevice()
  let compiles = 0
  const [made, madeLater] = [device.createRenderPipeline, device.createRenderPipelineAsync]
  device.createRenderPipeline = (d) => (compiles++, made.call(device, d))
  if (madeLater) device.createRenderPipelineAsync = (d) => (compiles++, madeLater.call(device, d))
  const own = handleOn(device)
  const first = await prepare(own)
  const once = compiles
  assert.ok(once > 0)
  const again = await prepare(own, first.raster)
  assert.equal(compiles, once, 'a module drawn again while held compiles nothing')
  releasePipelines(first.raster)
  releasePipelines(again.raster)
  await prepare(own)
  assert.equal(compiles, 2 * once, 'let go by every raster: compiled again, never kept for good')
})

test('two sessions drawing one module on one device each keep their own voxel twin', async () => {
  const { device } = fakeDevice()
  const first = await prepare(handleOn(device))
  voxelTwinOf(first.raster, first.visPipelineFront)
  await turns()
  const twin = voxelTwinOf(first.raster, first.visPipelineFront)
  assert.ok(twin, "the first session's twin landed")
  const second = await prepare(handleOn(device))
  assert.equal(second.visPipelineFront, first.visPipelineFront, "the device's one pipeline")
  assert.equal(voxelTwinOf(first.raster, first.visPipelineFront), twin, 'the first keeps its twin')
  assert.equal(
    voxelTwinOf(second.raster, second.visPipelineFront),
    undefined,
    'the second asks its own',
  )
  await turns()
  assert.ok(voxelTwinOf(second.raster, second.visPipelineFront), 'and draws with it once landed')
})

test("a session that drew voxels has its next preparation's twins made ahead, before they swap in", async () => {
  const own = handleOn(fakeDevice().device)
  const first = await prepare(own)
  voxelTwinOf(first.raster, first.visPipelineFront)
  await turns()
  const twin = voxelTwinOf(first.raster, first.visPipelineFront)
  assert.ok(twin)
  // Cut at the view's plane now: another module, another twin to compile.
  const next = await prepare(own, first.raster, 'pixel')
  const made = voxelTwinOf(next.raster, next.visPipelineFront)
  assert.ok(made, 'drawn at the first frame of the new pipelines, never a hole')
  assert.notEqual(made, twin, 'its own, cut at the plane')
  const none = await prepare(own, first.raster)
  assert.equal(
    voxelTwinOf(none.raster, none.visPipelineBack),
    undefined,
    'a face mode that drew none: asked',
  )
})

test('a voxel twin the device refuses for good is refused by name, and no walk waits for it', async () => {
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
  const own = handleOn(device)
  const raster = await prepare(own)
  assert.equal(voxelTwinOf(raster.raster, raster.visPipelineFront), undefined)
  await turns()
  assert.equal(voxelTwinOf(raster.raster, raster.visPipelineFront), undefined, 'none drawn')
  assert.equal(voxelTwinComing(raster.raster, raster.visPipelineFront), false, 'none awaited')
  assert.match(String(takeRefusals(own)), /voxel twin/, "said with the scene's other refusals")
})
