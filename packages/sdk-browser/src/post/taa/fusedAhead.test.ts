// The nearest velocity that flattens the motion blur's motion too (`fusedDispatch`) is a program no
// frame waits for: the blur flattens its own motion until it lands, the same motion. It is started
// ahead, wherever the chain holds a blur that draws (`startFusedVelocity`), never first asked by a move;
// so are the steps that read translucency drawn smaller than the image (`startTaaReach`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { taaInputs, taaShape, taaSlices } from './frame.fixture.ts'
import { createTemporalAntialiasing } from './temporalAntialiasing.ts'
import { createVelocity } from './velocity.ts'
import { pipelinesCompiling } from '../../lighting/deferred/compileLedger.ts'
import { gatedDevice } from '../../lighting/deferred/gatedDevice.fixture.ts'
import {
  BASE_VARIANT,
  FLAT_FORMS,
  TILE_FORMAT,
  type FusedFlatten,
} from '../effects/motionBlur/motionBlurLayout.ts'
import { startFusedVelocity } from '../effects/motionBlur/fusedAsk.ts'
import { EffectChain } from '../../../../sdk-core/src/world/effect/chain.ts'
import { createKindSettings } from '../effects/kindSettings.ts'
import { effect } from '../../../../sdk-core/src/world/effect/index.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { startTaaReach } from './velocityFrame.ts'
import { executionOf } from './waveOps.ts'
import { FULL_ANALYSIS } from './levels.ts'

/** Room for the storage textures the fused velocity writes beside the plain one's. */
const ROOMY = { limits: { maxStorageTexturesPerShaderStage: 8 } }

/** A temporal pass on a device whose compiles land when the test says, its targets made and every
 *  program they asked landed. */
async function landedPass() {
  const gpu = gatedDevice(ROOMY)
  const making = createTemporalAntialiasing(gpu.device, createVelocity(gpu.device))
  let temporal: Awaited<typeof making> | undefined
  void making.then((made) => (temporal = made))
  while (!temporal) await gpu.land()
  temporal.resize(taaShape(8, 4), 8, 4)
  while (pipelinesCompiling(gpu.device)) await gpu.land()
  return { gpu, temporal }
}

/** What a blur of the base variant hands the pass to flatten its motion into. */
function flattenOf(device: GPUDevice): FusedFlatten {
  const view = (format: GPUTextureFormat) =>
    device.createTexture({ size: [8, 4], format, usage: 0x0c }).createView()
  return {
    variant: BASE_VARIANT,
    params: device.createBuffer({ size: 256, usage: 0x40 }),
    flat: view(FLAT_FORMS[BASE_VARIANT.flat].format),
    tiles: view(TILE_FORMAT),
    tilesSecond: undefined,
    token: 1,
    written: false,
  }
}

test('a moving image whose fused velocity still compiles is drawn with the blur’s own flattening, no frame held', async () => {
  const { gpu, temporal } = await landedPass()
  const flatten = flattenOf(gpu.device)
  const image = () =>
    temporal.encode(gpu.device.createCommandEncoder(), taaInputs({ flatten }), [8, 4], taaSlices())
  const before = gpu.compiled.async
  image()
  assert.equal(gpu.compiled.async, before + 1, 'its compile is started by the image that needs it')
  assert.equal(flatten.written, false, 'the blur flattens its own motion meanwhile')
  assert.equal(pipelinesCompiling(gpu.device), false, 'and no frame waits for the compile')
  await gpu.land()
  flatten.written = false
  image()
  assert.equal(flatten.written, true, 'landed, the nearest velocity flattens the motion')
  temporal.dispose()
})

test('a chain that holds a blur starts the fused velocity ahead: both forms before a camera is named, its own after', async () => {
  const { gpu, temporal } = await landedPass()
  const cam = { perspective: 1 }
  const effects = new EffectChain().add(effect.bloom())
  const rt = {
    gpu: { temporal, kindSettings: createKindSettings() },
    context: { effects },
    lights: { store: { unlit: false } },
    capture: { capturing: false },
    run: { diagnostic: 'beauty', lastCamera: undefined as object | undefined, gate: { cam } },
  } as unknown as WebgpuPagesRuntime
  const started = () => gpu.compiled.async
  const before = started()
  startFusedVelocity(rt)
  assert.equal(started(), before, 'a chain without a blur asks none')
  effects.add(effect.motionBlur())
  startFusedVelocity(rt)
  assert.equal(started(), before + 2, 'the perspective’s form and the orthographic one')
  assert.equal(pipelinesCompiling(gpu.device), false, 'started, never held')
  startFusedVelocity(rt)
  assert.equal(started(), before + 2, 'asked once')
  await gpu.land()
  const flatten = flattenOf(gpu.device)
  temporal.encode(gpu.device.createCommandEncoder(), taaInputs({ flatten }), [8, 4], taaSlices())
  assert.equal(flatten.written, true, 'the first move finds it compiled')
  // A view of two directions, through a named perspective camera: its own form alone.
  Object.assign(rt.context, { motionBlurDirections: 2 })
  rt.run.lastCamera = {} as never
  startFusedVelocity(rt)
  assert.equal(started(), before + 3, 'the camera’s form alone')
  temporal.dispose()
})

test('the steps that read translucency drawn smaller than the image are started ahead: the first image that binds them holds no frame', async () => {
  const { gpu, temporal } = await landedPass()
  const before = gpu.compiled.async
  const rt = {
    gpu: { temporal, translucency: { reduced: {} } },
    blendState: { blendGpu: [] as unknown[] },
    context: {},
  } as unknown as WebgpuPagesRuntime
  startTaaReach(rt, gpu.device)
  assert.equal(gpu.compiled.async, before, 'a scene without a transparent asks none')
  rt.blendState.blendGpu.push({})
  startTaaReach(rt, gpu.device)
  assert.equal(gpu.compiled.async, before + 3, 'the relaxation and the rejection, resurrecting too')
  assert.equal(pipelinesCompiling(gpu.device), false, 'started, never held')
  await gpu.land()
  const run = executionOf(rt, gpu.device)
  const inputs = taaInputs({ reducedTranslucency: true })
  assert.equal(temporal.ready(inputs, taaSlices(), FULL_ANALYSIS, false, run), true)
  assert.equal(pipelinesCompiling(gpu.device), false, 'the image that binds them finds them made')
  temporal.dispose()
})
