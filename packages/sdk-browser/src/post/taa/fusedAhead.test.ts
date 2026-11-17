// The nearest velocity that flattens the motion blur's motion too (`fusedDispatch`) is known ahead
// wherever the chain holds a blur that draws, in the form of the view's projection
// (`askFusedVelocity`), at prepare, never first by a move: the session's first image waits for it.
// After it, it is swapped in (`fusedSwapped`): the blur flattens its own motion until it lands, as
// where the device cannot bind it, no frame held. The steps that read translucency drawn smaller than the image are started ahead
// (`startTaaReach`), on the grid step the targets are made for, none before they are made.
import test from 'node:test'
import assert from 'node:assert/strict'
import { NO_GATE, taaInputs, taaShape, taaSlices } from './frame.fixture.ts'
import { createTemporalAntialiasing } from './temporalAntialiasing.ts'
import { createVelocity } from './velocity.ts'
import {
  noteFirstImage,
  pipelinesCompiling,
  swapsSettled,
  type LandingGate,
} from '../../lighting/deferred/compileLedger.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { gatedDevice } from '../../lighting/deferred/gatedDevice.fixture.ts'
import { BASE_VARIANT } from '../../modules/effects/motionBlur/kit.fixture.ts'
import {
  FLAT_FORMS,
  type FusedFlatten,
  TILE_FORMAT,
} from '../../modules/effects/motionBlur/engine.ts'
import { askFusedVelocity, createKindSettings } from '../../modules/effects/engine.ts'
import { EffectChain } from '../../../../sdk-core/src/world/effect/chain.ts'
import { effect } from '../../../../sdk-core/src/world/effect/index.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { startTaaReach } from './velocityFrame.ts'
import { executionOf } from './waveOps.ts'
import { FULL_ANALYSIS, type AnalysisStep } from './levels.ts'

/** Room for the storage textures the fused velocity writes beside the plain one's. */
const ROOMY = { limits: { maxStorageTexturesPerShaderStage: 8 } }

/** A temporal pass on a device whose compiles land when the test says, made, no target yet. */
async function madePass() {
  const gpu = gatedDevice(ROOMY)
  const making = createTemporalAntialiasing(gpu.device, createVelocity(gpu.device))
  let temporal: Awaited<typeof making> | undefined
  void making.then((made) => (temporal = made))
  while (!temporal) await gpu.land()
  return { gpu, temporal }
}

/** `madePass`, its targets made on the analysis grid of `step` and every program they asked
 *  landed. */
async function landedPass(step: AnalysisStep = 1) {
  const { gpu, temporal } = await madePass()
  temporal.resize(taaShape(8, 4), 8, 4, step)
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

test("a moving image whose fused velocity compiles after the session's first image holds no frame: the blur flattens its own motion, a page's read waits for it, its landing draws the view again", async () => {
  const { gpu, temporal } = await landedPass()
  noteFirstImage(gpu.device)
  const told: number[] = []
  const gate: LandingGate = { resourcesChanged: (cause) => void told.push(cause) }
  const flatten = flattenOf(gpu.device)
  // The image as the frame draws it: the program swapped in, then the pass encoded.
  const image = () => {
    temporal.fusedSwapped(flatten.variant, gate)
    temporal.encode(gpu.device.createCommandEncoder(), taaInputs({ flatten }), [8, 4], taaSlices())
  }
  const before = gpu.compiled.async
  image()
  assert.equal(gpu.compiled.async, before + 1, 'its compile is started')
  // Was: the encode asked it, and every frame waited for it.
  assert.equal(pipelinesCompiling(gpu.device), false, 'no frame waits for it')
  assert.equal(flatten.written, false, 'the blur flattens its own motion meanwhile')
  const read = swapsSettled(gpu.device)
  assert.ok(read, "a page's read waits for it")
  await gpu.land()
  await read
  assert.deepEqual(told, [CAUSE.programLanded], 'its landing draws the view again, once')
  image()
  assert.equal(flatten.written, true, 'landed, the nearest velocity flattens the motion')
  assert.equal(told.length, 1, 'a compiled program is only read')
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
  // The targets on the render texels (the step 1), the step the thin geometry detection runs on;
  // the grid of 2×2's, where it runs none and no relaxation is started, is held below.
  const { gpu, temporal } = await landedPass()
  const before = gpu.compiled.async
  // The transparents the test adds, held as a plain list: the runtime's type reads whole items, of
  // which the start reads only the count.
  const blendGpu: object[] = []
  const rt = {
    gpu: { temporal, translucency: { reduced: {} } },
    blendState: { blendGpu, retiredItems: 0 },
    context: {},
  } as unknown as WebgpuPagesRuntime
  startTaaReach(rt, gpu.device)
  assert.equal(gpu.compiled.async, before, 'a scene without a transparent asks none')
  blendGpu.push({})
  // Its one transparent retired by a class move: started all the same, for the move back, which
  // draws it at the next image, to find them made.
  rt.blendState.retiredItems = 1
  startTaaReach(rt, gpu.device)
  assert.equal(gpu.compiled.async, before + 3, 'the relaxation and the rejection, resurrecting too')
  rt.blendState.retiredItems = 0
  startTaaReach(rt, gpu.device)
  assert.equal(gpu.compiled.async, before + 3, 'drawn again: started already')
  assert.equal(pipelinesCompiling(gpu.device), false, 'started, never held')
  await gpu.land()
  const run = executionOf(rt, gpu.device)
  const plain = await landedPass()
  plain.temporal.startReduced(run, false)
  const started = plain.gpu.compiled.async
  plain.temporal.startReduced(run, true)
  assert.equal(
    plain.gpu.compiled.async,
    started + 1,
    'a history that resurrects later: its step too',
  )
  plain.temporal.dispose()
  const inputs = taaInputs({ reducedTranslucency: true })
  assert.equal(temporal.ready(NO_GATE, inputs, taaSlices(), FULL_ANALYSIS, false, run), true)
  assert.equal(pipelinesCompiling(gpu.device), false, 'the image that binds them finds them made')
  temporal.dispose()
})

test('the steps that read translucency drawn smaller are started on the grid step the targets hold, under the key that step binds, again where the step changes: its image finds them made, compiling nothing more', async () => {
  const { gpu, temporal } = await landedPass(2)
  const rt = {
    gpu: { temporal, translucency: { reduced: {} } },
    blendState: { blendGpu: [{}] },
    context: {},
  } as unknown as WebgpuPagesRuntime
  // The step the targets hold changes during the session, as a swap remakes them (`drawnWork`).
  for (const step of [2, 1] as const) {
    temporal.resize(taaShape(8, 4), 8, 4, step)
    while (pipelinesCompiling(gpu.device)) await gpu.land()
    const before = gpu.compiled.async
    startTaaReach(rt, gpu.device)
    // The rejection, resurrecting too, and the relaxation where the thin geometry detection runs.
    assert.equal(gpu.compiled.async - before, step === 1 ? 3 : 2, `step ${step}: those it binds`)
    await gpu.land()
    const started = gpu.compiled.async
    // The analysis an image of this step draws: the thin geometry detection on the render texels.
    const work = { ...FULL_ANALYSIS, thin: step === 1 }
    const inputs = taaInputs({ reducedTranslucency: true })
    const run = executionOf(rt, gpu.device)
    for (const resurrects of [false, true]) {
      const slices = { ...taaSlices(), resurrects }
      const said = `step ${step}, ${resurrects ? '' : 'not '}resurrecting`
      assert.equal(temporal.ready(NO_GATE, inputs, slices, work, false, run), true, `${said}: made`)
    }
    assert.equal(gpu.compiled.async, started, `step ${step}: the programs bound are those started`)
    assert.equal(pipelinesCompiling(gpu.device), false, `step ${step}: no frame waits`)
  }
  temporal.dispose()
})

// Before the targets are made their step is not known: a start then would take the grid's of 2×2,
// whose programs no image binds where the first targets are made on the render texels.
test('the smaller translucency’s steps: none before the targets, then their step’s', async () => {
  const { gpu, temporal } = await madePass()
  const rt = {
    gpu: { temporal, translucency: { reduced: {} } },
    blendState: { blendGpu: [{}] },
    context: {},
  } as unknown as WebgpuPagesRuntime
  const before = gpu.compiled.async
  startTaaReach(rt, gpu.device)
  assert.equal(gpu.compiled.async, before, 'none before the targets are made')
  // The first targets, made on the render texels, as the thin geometry detection asks.
  temporal.resize(taaShape(8, 4), 8, 4, 1)
  while (pipelinesCompiling(gpu.device)) await gpu.land()
  const made = gpu.compiled.async
  startTaaReach(rt, gpu.device)
  assert.equal(gpu.compiled.async - made, 3, 'the relaxation and the rejection, resurrecting too')
  temporal.dispose()
})
