// The nearest velocity that flattens the motion blur's motion too (`fusedDispatch`) has no stand-in:
// the blur's own flattening picks other texels. It is asked, the frames held, wherever the chain holds
// a blur that draws, in the form of the view's projection (`askFusedVelocity`), at prepare, never first
// by a move. The steps that read translucency drawn smaller than the image are started ahead
// (`startTaaReach`).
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
import { askFusedVelocity } from '../effects/motionBlur/fusedAsk.ts'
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

test('a moving image whose fused velocity is not compiled is held: the blur’s own flattening is another image', async () => {
  const { gpu, temporal } = await landedPass()
  const flatten = flattenOf(gpu.device)
  const image = () =>
    temporal.encode(gpu.device.createCommandEncoder(), taaInputs({ flatten }), [8, 4], taaSlices())
  const before = gpu.compiled.async
  image()
  assert.equal(gpu.compiled.async, before + 1, 'its compile is asked, the last resort')
  assert.equal(pipelinesCompiling(gpu.device), true, 'the frames wait for it')
  assert.equal(flatten.written, false)
  await gpu.land()
  image()
  assert.equal(flatten.written, true, 'landed, the nearest velocity flattens the motion')
  temporal.dispose()
})

test('a chain that holds a blur asks the fused velocity ahead, held, in the one form of the view’s projection', async () => {
  const { gpu, temporal } = await landedPass()
  const cam = { perspective: 1 }
  const effects = new EffectChain().add(effect.bloom())
  // The frame state the test moves, held as a plain value: the runtime's type reads a whole camera,
  // of which the ask reads only whether a frame drew through one.
  const run = { diagnostic: 'beauty', lastCamera: undefined as object | undefined, gate: { cam } }
  const rtOf = (orthographicView: boolean) =>
    ({
      gpu: { temporal, kindSettings: createKindSettings() },
      context: { effects, orthographicView },
      lights: { store: { unlit: false } },
      capture: { capturing: false },
      run,
    }) as unknown as WebgpuPagesRuntime
  const rt = rtOf(false)
  const asked = () => gpu.compiled.async
  const before = asked()
  askFusedVelocity(rt)
  assert.equal(asked(), before, 'a chain without a blur asks none')
  effects.add(effect.motionBlur())
  askFusedVelocity(rt)
  assert.equal(asked(), before + 1, 'the form of the first view’s projection alone')
  assert.equal(pipelinesCompiling(gpu.device), true, 'held: the first image waits for it')
  askFusedVelocity(rt)
  assert.equal(asked(), before + 1, 'asked once')
  await gpu.land()
  const flatten = flattenOf(gpu.device)
  temporal.encode(gpu.device.createCommandEncoder(), taaInputs({ flatten }), [8, 4], taaSlices())
  assert.equal(flatten.written, true, 'the first move finds it compiled')
  // A view framed through an orthographic camera flattens into floats: its own form.
  askFusedVelocity(rtOf(true))
  assert.equal(asked(), before + 2, 'the orthographic form')
  // A named camera's own projection, once a frame drew through it.
  run.lastCamera = {}
  cam.perspective = 0
  askFusedVelocity(rt)
  assert.equal(asked(), before + 2, 'the orthographic form, asked already')
  temporal.dispose()
})

test('the steps that read translucency drawn smaller than the image are started ahead, the relaxation where the thin geometry detection runs: the first image that binds them holds no frame', async () => {
  const { gpu, temporal } = await landedPass()
  const before = gpu.compiled.async
  // The transparents the test adds, held as a plain list: the runtime's type reads whole items, of
  // which the start reads only the count.
  const blendGpu: object[] = []
  const rt = {
    gpu: { temporal, translucency: { reduced: {} } },
    blendState: { blendGpu, retiredItems: 0 },
    context: {},
    run: {},
  } as unknown as WebgpuPagesRuntime
  startTaaReach(rt, gpu.device)
  assert.equal(gpu.compiled.async, before, 'a scene without a transparent asks none')
  blendGpu.push({})
  // Its one transparent retired by a class move: started all the same, for the move back, which
  // draws it at the next image, to find them made.
  rt.blendState.retiredItems = 1
  startTaaReach(rt, gpu.device)
  assert.equal(gpu.compiled.async, before + 2, 'the rejection, resurrecting too: no relaxation')
  rt.blendState.retiredItems = 0
  startTaaReach(rt, gpu.device)
  assert.equal(gpu.compiled.async, before + 2, 'drawn again: started already')
  Object.assign(rt.context, { temporalThinGeometry: true })
  startTaaReach(rt, gpu.device)
  assert.equal(gpu.compiled.async, before + 3, 'the thin geometry detected: its relaxation')
  assert.equal(pipelinesCompiling(gpu.device), false, 'started, never held')
  await gpu.land()
  const run = executionOf(rt, gpu.device)
  const plain = await landedPass()
  plain.temporal.startReduced(run, false, true)
  const started = plain.gpu.compiled.async
  plain.temporal.startReduced(run, true, true)
  assert.equal(
    plain.gpu.compiled.async,
    started + 1,
    'a history that resurrects later: its step too',
  )
  plain.temporal.dispose()
  const inputs = taaInputs({ reducedTranslucency: true })
  assert.equal(temporal.ready(inputs, taaSlices(), FULL_ANALYSIS, false, run), true)
  assert.equal(pipelinesCompiling(gpu.device), false, 'the image that binds them finds them made')
  temporal.dispose()
})
