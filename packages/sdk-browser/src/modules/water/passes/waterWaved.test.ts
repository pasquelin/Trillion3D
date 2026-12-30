// The water's tile list as subgroups (`thinWaterWaveOps`) is started ahead where the scene
// holds water and the setting asks it (`startWaterWaved`), never by the water's held preparation, and
// a frame that lists the tiles while it compiles lists them with the plain list, the same tiles: no
// frame waits for it. The water's code asks its own programs for the image that binds them where the
// scene may draw water — held at the preparation, started after the session's first image, no frame
// held, the landing drawing the view again once for the whole set — and starts the subgroup list
// once they landed; a program the device refused for good leaves the set never landed, for the
// passes and the subgroup list alike (`passSlot.ask`, `waterProgramsLanded`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { gatedDevice } from '../../../lighting/deferred/gatedDevice.fixture.ts'
import { landUntil } from '../../../lighting/deferred/swapIn.fixture.ts'
import { noteFirstImage, pipelinesCompiling } from '../../../lighting/deferred/compileLedger.ts'
import { waterScenePipelines } from './waterSceneStages.ts'
import { encodeTileList } from './waterDepthPhases.ts'
import { startWaterWaved, type WaterFrame } from './waterFrame.ts'
import { passSlot } from './waterCode.ts'
import { litBlendPipelines } from '../../../blend/draw.ts'
import { waterProgramsLanded } from './waterProgramSet.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { pipelinesSetIn } from '../../../../../../tests/kit/fakeDevice/fakeStandIns.ts'

/** What a program's landing tells: the count of the times the view was drawn again. */
const landings = { told: 0, resourcesChanged: () => void landings.told++ }

/** A runtime whose programs cut water, its scene holding `items` water items, its setting `waveOps`;
 *  no light declared, the image unlit: the lights' key its code asks the programs on (`pickKeyOf`). */
const waterRt = (waveOps: boolean, items = 1, lit = { programs: [] }) =>
  ({
    run: { gate: landings },
    lights: { store: { unlit: true } },
    // The blend program's water pipelines, none of them: the set is the passes' own; `lit`, its lit
    // variant's the passes bind (`litBlendPipelines`), the base's unless the test gives its own.
    vis: { blendPipelines: { water: { programs: [] }, lit: () => ({ water: lit }) } },
    blendState: { waterItems: Array.from({ length: items }, () => ({})) },
    context: { thinWaterWaveOps: waveOps },
    // No pass of it reads the vectors: the water's patch of them is asked by none.
    ...{ gpu: {}, bounce: { wanted: false } },
  }) as unknown as WebgpuPagesRuntime

test('the subgroup tile list is started ahead where the scene holds water and its setting asks it, never by the held preparation', async () => {
  const gpu = gatedDevice({ features: ['subgroups'] })
  const stages = waterScenePipelines(gpu.device)
  const before = gpu.compiled.async
  void stages.prepare()
  assert.equal(stages.waved()!.pending, false, 'the held preparation leaves it out')
  const held = gpu.compiled.async - before
  // A scene without water never reaches it: its code asks nothing there (`passSlot.ask`, below).
  startWaterWaved(waterRt(false), gpu.device)
  assert.equal(stages.waved()!.pending, false, 'its setting off: none')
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
  const encoder = gpu.device.createCommandEncoder()
  const set = pipelinesSetIn<GPUComputePipeline>(encoder)
  const buffer = gpu.device.createBuffer({ size: 64, usage: 0x88 })
  const rt = {
    blendState: { waterItems: [] },
    gpu: { targetSize: [16, 16] },
    run: {
      gate: {
        cam: { viewProjection: Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1) },
      },
    },
  }
  const frame = {
    ...{ rt, encoder },
    stages,
    settings: { thinWaterWaveOps: true },
    listed: true,
    prepass: true,
    scene: { kernels: {} as GPUBindGroup },
    width: 16,
    height: 16,
    targets: { tileMask: buffer, tileArgs: buffer },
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

/** Whether the water's set on `gpu`'s device landed for the lit variant of `rt`'s blend program the
 *  passes bind (`waterProgramsLanded`). */
const landedFor = (rt: WebgpuPagesRuntime, device: GPUDevice) =>
  waterProgramsLanded(device, litBlendPipelines(rt, device, {}).water!, landings)

test("the water's code asks its own programs where the scene may draw water, the frames waiting for them, and starts the subgroup list once they landed", async () => {
  const gpu = gatedDevice({ features: ['subgroups'] })
  const stages = waterScenePipelines(gpu.device)
  passSlot.ask?.(waterRt(true, 0), gpu.device)
  assert.equal(pipelinesCompiling(gpu.device), false, 'a scene without water: none asked')
  const rt = waterRt(true)
  passSlot.ask?.(rt, gpu.device)
  assert.equal(pipelinesCompiling(gpu.device), true, 'asked, the frames that bind them waiting')
  assert.equal(stages.waved()!.pending, false, 'the subgroup list waits for them')
  while (!landedFor(rt, gpu.device)) await gpu.land()
  passSlot.ask?.(rt, gpu.device)
  assert.equal(stages.waved()!.pending, true, 'started once they landed')
  assert.equal(pipelinesCompiling(gpu.device), false, 'held by none')
})

test("after the session's first image the water's code starts its programs, no frame held, and their landing draws the view again", async () => {
  const gpu = gatedDevice({ features: ['subgroups'] })
  noteFirstImage(gpu.device)
  const stages = waterScenePipelines(gpu.device)
  const rt = waterRt(true)
  const told = landings.told
  passSlot.ask?.(rt, gpu.device)
  assert.equal(pipelinesCompiling(gpu.device), false, 'no frame waits for them')
  assert.equal(stages.depthCopy.pipeline.pending, true, 'started')
  await gpu.land()
  assert.equal(landings.told, told + 1, 'landed: the view drawn again once for the whole set')
  assert.equal(landedFor(rt, gpu.device), true)
})

test('a program the device refused for good leaves the set never landed: no water drawn, no subgroup list started', async () => {
  const gpu = gatedDevice({ features: ['subgroups'] })
  const refused = async () => {
    throw new GPUPipelineError('NO', { reason: 'validation' })
  }
  gpu.device.createRenderPipelineAsync = refused
  gpu.device.createComputePipelineAsync = refused
  const stages = waterScenePipelines(gpu.device)
  void stages.prepare().catch(() => undefined)
  await landUntil(gpu.land, () => stages.depthCopy.pipeline.unavailable, 10)
  assert.equal(stages.depthCopy.pipeline.unavailable, true, 'refused for good')
  const rt = waterRt(true)
  assert.equal(landedFor(rt, gpu.device), false, 'the set never lands')
  passSlot.ask?.(rt, gpu.device)
  assert.equal(stages.waved()!.pending, false, 'the subgroup list not started')
})

test("the code follows the lit variant's water the passes bind: one set, its landing told once", async () => {
  const gpu = gatedDevice({ features: ['subgroups'] })
  noteFirstImage(gpu.device)
  const lit = { programs: [] }
  const rt = waterRt(true, 1, lit)
  const told = landings.told
  passSlot.ask?.(rt, gpu.device)
  // The passes' own check, on the water of the lit variant they bind (`encodeWater`).
  waterProgramsLanded(gpu.device, lit as never, landings)
  await gpu.land()
  assert.equal(landings.told, told + 1, 'one set followed, told once')
})
