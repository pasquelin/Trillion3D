// The water's tile list as subgroups (`singleLayerWaterWaveOps`) is started with the water's programs,
// and a frame that lists the tiles while it compiles lists them with the plain list, the same tiles:
// no frame waits for it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { gatedDevice } from '../../lighting/deferred/gatedDevice.fixture.ts'
import { pipelinesCompiling } from '../../lighting/deferred/compileLedger.ts'
import { waterScenePipelines } from './waterSceneStages.ts'
import { encodeTileList } from './waterPassPhases.ts'
import type { WaterFrame } from './waterFrame.ts'

test('the subgroup tile list is started with the water’s programs, and a frame lists with the plain one meanwhile, held by none', async () => {
  const ahead = gatedDevice({ features: ['subgroups'] })
  void waterScenePipelines(ahead.device).prepare()
  assert.equal(
    waterScenePipelines(ahead.device).waved()!.pending,
    true,
    'the preparation starts the subgroup list',
  )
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
