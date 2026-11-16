// The water's tile list as subgroups (`singleLayerWaterWaveOps`) is started ahead where the scene
// holds water and the setting asks it (`startWaterWaved`), never by the water's held preparation, and
// a frame that lists the tiles while it compiles lists them with the plain list, the same tiles: no
// frame waits for it. The water's code asks its own programs for the image that binds them where the
// scene may draw water, and starts the subgroup list once they landed (`passSlot.ask`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { gatedDevice } from '../../../lighting/deferred/gatedDevice.fixture.ts'
import { pipelinesCompiling } from '../../../lighting/deferred/compileLedger.ts'
import { waterScenePipelines } from './waterSceneStages.ts'
import { encodeTileList } from './waterPassPhases.ts'
import { startWaterWaved, type WaterFrame } from './waterFrame.ts'
import { passSlot } from './waterCode.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'

/** A runtime whose programs cut water, its scene holding `items` water items, its setting `waveOps`. */
const waterRt = (waveOps: boolean, items = 1) =>
  ({
    vis: { blendPipelines: { water: {} } },
    blendState: { waterItems: Array.from({ length: items }, () => ({})) },
    context: { singleLayerWaterWaveOps: waveOps },
  }) as unknown as WebgpuPagesRuntime

test('the subgroup tile list is started ahead where the scene holds water and its setting asks it, never by the held preparation', async () => {
  const gpu = gatedDevice({ features: ['subgroups'] })
  const stages = waterScenePipelines(gpu.device)
  const before = gpu.compiled.async
  void stages.prepare()
  assert.equal(stages.waved()!.pending, false, 'the held preparation leaves it out')
  const held = gpu.compiled.async - before
  startWaterWaved(waterRt(false), gpu.device)
  startWaterWaved(waterRt(true, 0), gpu.device)
  assert.equal(stages.waved()!.pending, false, 'its setting off, or a scene without water: none')
  startWaterWaved(waterRt(true), gpu.device)
  assert.equal(stages.waved()!.pending, true, 'started')
  assert.equal(gpu.compiled.async - before, held + 1, 'after the held ones')
  assert.equal(pipelinesCompiling(gpu.device), false, 'held by none')
  await gpu.land()
  assert.equal(stages.waved()!.ready, true, 'landed')
})

test('a frame lists the tiles with the plain list while the subgroup one compiles, held by none', async () => {
  // A device whose plain list landed and whose subgroup list was never asked: the frame asks it.
  const gpu = gatedDevice({ features: ['subgroups'] })
  const stages = waterScenePipelines(gpu.device)
  let landed = false
  void Promise.all(
    [stages.marks, stages.lists, stages.dispatch].map((stage) => stage.prepare()),
  ).then(() => (landed = true))
  while (!landed) await gpu.land()
  const set: GPUComputePipeline[] = []
  const encoder = gpu.device.createCommandEncoder()
  const begin = encoder.beginComputePass.bind(encoder)
  encoder.beginComputePass = (descriptor) => {
    const pass = begin(descriptor)
    const setPipeline = pass.setPipeline.bind(pass)
    pass.setPipeline = (pipeline) => (set.push(pipeline), setPipeline(pipeline))
    return pass
  }
  const buffer = gpu.device.createBuffer({ size: 64, usage: 0x88 })
  const frame = {
    encoder,
    stages,
    settings: { singleLayerWaterWaveOps: true },
    listed: true,
    prepass: true,
    scene: { kernels: {} as GPUBindGroup },
    targets: { tileMask: buffer, tileArgs: buffer, tilesAcross: 2, tilesDown: 2 },
  } as unknown as WaterFrame
  assert.equal(encodeTileList(frame), 3, 'the tiles are listed')
  assert.equal(stages.waved()!.pending, true, 'the subgroup list compiles')
  assert.ok(set.includes(stages.lists.get()!), 'by the plain list')
  assert.equal(pipelinesCompiling(gpu.device), false, 'no frame waits for the subgroup one')
  await gpu.land()
  set.length = 0
  encodeTileList(frame)
  assert.ok(set.includes(stages.waved()!.get()!), 'landed, the subgroup list takes over')
})

test("the water's code asks its own programs where the scene may draw water, the frames waiting for them, and starts the subgroup list once they landed", async () => {
  const gpu = gatedDevice({ features: ['subgroups'] })
  const stages = waterScenePipelines(gpu.device)
  passSlot.ask?.(waterRt(true, 0), gpu.device)
  assert.equal(pipelinesCompiling(gpu.device), false, 'a scene without water: none asked')
  const rt = waterRt(true)
  passSlot.ask?.(rt, gpu.device)
  assert.equal(pipelinesCompiling(gpu.device), true, 'asked, the frames that bind them waiting')
  assert.equal(stages.waved()!.pending, false, 'the subgroup list waits for them')
  while (!stages.ask()) await gpu.land()
  passSlot.ask?.(rt, gpu.device)
  assert.equal(stages.waved()!.pending, true, 'started once they landed')
  assert.equal(pipelinesCompiling(gpu.device), false, 'held by none')
})
