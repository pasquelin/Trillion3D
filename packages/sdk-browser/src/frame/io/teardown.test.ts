// A session's teardown on the world's device, which outlives it: whatever one of its steps threw,
// every step runs, its encoders settle and what it retired goes; a teardown leaves nothing on the
// device its handle made but what is held by design.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { SHADOW_LIMITS, camera, quadScene } from '../backend/testScenes.fixture.ts'
import { MANIFEST_IDENTITY } from '../../session/engine/pagesEngine.fixture.ts'
import { createWebgpuPagesRuntime } from '../backend/runtime.ts'
import { prepareWebgpuBackend } from '../prepare/prepare.ts'
import { renderWebgpuPages } from '../render/render.ts'
import { flushWebgpuPages } from '../render/flush.ts'
import { disposeWebgpuPages } from './metrics.ts'
import { retire, retireBacklog } from '../../gpu/core/frameRetire.ts'
import { opened } from '../../gpu/core/frameRetire.fixture.ts'
import { createTextureCaches } from '../../materials/texture/textureCaches.ts'
import { createPageCache } from '../../geometry/streaming/pageCache.ts'
import { installGpuDeviceLedger, type GpuDeviceLedger } from '../../gpu/core/deviceLedger.ts'
import { holdDeviceTenure } from '../../gpu/core/deviceTenure.ts'
import { EffectChain } from '../../../../sdk-core/src/world/effect/chain.ts'
import { Bloom } from '../../../../sdk-core/src/world/effect/bloom.ts'
import { testKernel } from '../../modules/effects/bloom/kit.fixture.ts'
import { createSceneLightStore } from '../../../../sdk-core/src/scene/light/store.ts'
import { SUN } from '../../../../sdk-core/src/scene/light/shadow/lightShadow.fixture.ts'
import { families } from '../../session/host/families.ts'
import { validateSceneAtmosphere } from '../../../../sdk-core/src/scene/core/atmosphere.ts'
import { createSceneCubeCaptureStore } from '../../../../sdk-core/src/scene/cubeCapture/store.ts'
import type { SceneEnvironment } from '../../../../sdk-core/src/scene/core/environment.ts'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { applySkyToRuntime } from '../../modules/sky/kit.fixture.ts'
import { word } from '../render/skyFollow.fixture.ts'
import type { EngineContext } from '../../session/engine/types.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { clearGlass } from '../../../../../tests/kit/device/backdropScene.ts'
import { stepUntil } from '../../../../../tests/kit/turns.ts'

installGpuGlobals()

/** A session of `scene` on `device`, `context` over its own, prepared and drawn `frames` times. */
async function drawnSession(
  device: GPUDevice,
  frames: number,
  context: Partial<EngineContext> = {},
  scene = quadScene(),
) {
  const rt = createWebgpuPagesRuntime({
    textureCaches: createTextureCaches(createPageCache()),
    ...scene,
    metadata: { ...scene.metadata, ...MANIFEST_IDENTITY },
    gpuDevice: device,
    maxResidentPages: 2,
    viewport: [64, 64],
    ...context,
  })
  await prepareWebgpuBackend(rt, device)
  await drawFrames(rt, frames)
  return { rt, scene }
}

/** `frames` images of `rt` drawn, each flushed. */
async function drawFrames(rt: WebgpuPagesRuntime, frames: number) {
  for (let k = 0; k < frames; k++) {
    renderWebgpuPages(rt, camera())
    await flushWebgpuPages(rt, { image: false })
  }
}

test('a teardown step that throws leaves no encoder of the session open, nor anything it retired', async () => {
  const gpu = fakeDevice({ limits: SHADOW_LIMITS })
  const { rt, scene } = await drawnSession(gpu.device, 1)
  // An encoder of the session still open, and a table it replaced meanwhile.
  opened(gpu.device)
  const table = gpu.device.createBuffer({
    label: 'Trillion3D replaced table',
    size: 64,
    usage: GPUBufferUsage.STORAGE,
  })
  retire(gpu.device, table)
  rt.services.residency.quietPending = () => {
    throw new Error('a teardown step failed')
  }
  // Refused once every step ran, never at once: the caller's sweep is still attached to it.
  const closing = disposeWebgpuPages(rt)
  assert.ok(closing instanceof Promise)
  assert.deepEqual(retireBacklog(gpu.device), {
    retired: 0,
    open: 0,
    oldestOpenSubmits: null,
    orphaned: 0,
  })
  assert.ok(
    gpu.destroyed.some(({ label }) => label === 'Trillion3D replaced table'),
    'what it retired is destroyed',
  )
  assert.equal(rt.gpu.cache, undefined, 'the steps after the one that threw ran')
  await assert.rejects(closing, /a teardown step failed/)
  scene.geometry.dispose()
  scene.material.dispose()
})

/** What a torn-down session's handle still holds, swept with it (`sweepSession`): nothing. The
 *  stand-ins its passes bind are the device's tenure's, destroyed once the last holder of the
 *  device lets it go (`deviceTenure.ts`); anything the sweep finds is a resource a teardown
 *  forgot. */

test('a session drawn then torn down leaves nothing its teardown forgot', async () => {
  const gpu = fakeDevice({ limits: SHADOW_LIMITS })
  const ledger = installGpuDeviceLedger(gpu.device)
  // The world that holds the device across its sessions: its stand-ins end with it.
  const tenure = holdDeviceTenure(gpu.device)
  const { rt, scene } = await drawnSession(gpu.device, 3)
  const made = Object.keys(ledger.snapshot().byLabel)
  // The strands' velocity rule is made by an image that patches strands alone, and given back with
  // its stage there (`post/taa/hairVelocityPatch.test.ts`).
  assert.ok(made.includes('Trillion3D TAA measures view'), 'Trillion3D TAA measures view made')
  await disposeWebgpuPages(rt)
  tenure()
  const forgotten = ledger.sweep()
  assert.deepEqual(forgotten, [])
  scene.geometry.dispose()
  scene.material.dispose()
})

/** What a lit session draws besides the quad: `context` over its own, the `scene` it draws, the
 *  `environment` it is lit in, and what is `given` it once prepared — its sky. */
type Lit = {
  context?: Partial<EngineContext>
  scene?: ReturnType<typeof quadScene>
  environment?: SceneEnvironment
  given?: (rt: WebgpuPagesRuntime) => void
  /** What the session goes through between its last kind made and its teardown. */
  lived?: (rt: WebgpuPagesRuntime, gpu: ReturnType<typeof fakeDevice>) => Promise<void>
  /** What makes a step of the teardown throw, set on the device and its ledger before the session. */
  rigged?: (device: GPUDevice, ledger: GpuDeviceLedger) => void
}

/**
 * What a lit session leaves once torn down: the sun over its scene — the image lit and finished,
 * so it shows its chain (`effectsShown`), its air and its fog —, drawn until each of `kinds`, a
 * resource named by its label, is made (sixteen images at most, once what the first bound
 * settled), then torn down on the world's device, which holds its tenure across. The kinds it never
 * made, and what the sweep finds its teardown forgot; `rigged`, the error its close was refused
 * with and what it left retired. The effect chain's code, which a frame that draws one waits for,
 * has arrived before prepare asks its kinds.
 */
async function litTeardown(kinds: readonly string[], lit: Lit = {}) {
  const { context = {}, scene = quadScene(), environment = {}, given, lived, rigged } = lit
  await families.effects.load()
  const gpu = fakeDevice({ limits: SHADOW_LIMITS })
  const ledger = installGpuDeviceLedger(gpu.device)
  const tenure = holdDeviceTenure(gpu.device)
  rigged?.(gpu.device, ledger)
  const sceneLights = createSceneLightStore()
  sceneLights.add(SUN)
  sceneLights.setEnvironment({ exposure: 1, ...environment })
  const { rt } = await drawnSession(gpu.device, 1, { ...context, sceneLights }, scene)
  given?.(rt)
  await rt.gpu.effects?.settled()
  const unmade = () => {
    const made = ledger.snapshot().byLabel
    return kinds.filter((kind) => !(kind in made))
  }
  await stepUntil(() => !unmade().length, 16, drawFrames, rt, 1)
  const never = unmade()
  await lived?.(rt, gpu)
  const refused = await disposeWebgpuPages(rt).then(
    () => undefined,
    (error: Error) => error.message,
  )
  const { retired } = retireBacklog(gpu.device)
  tenure()
  const forgotten = ledger.sweep()
  scene.geometry.dispose()
  scene.material.dispose()
  return { never, forgotten, ...(rigged && { refused, retired }) }
}

/** Nothing a kind never made, nothing a teardown forgot. */
const CLEAN = { never: [], forgotten: [] }

// Behaviour: a session whose image goes through a bloom (`EffectChain`) leaves nothing its teardown
// forgot either: the bloom's composite gives its look back with the bloom (`createComposite`'s
// `release`), where the uniform it blends the glow by stayed for the handle's sweep at every close.
test('a session drawn through a bloom then torn down leaves nothing its teardown forgot', async () => {
  const effects = new EffectChain().add(new Bloom())
  assert.deepEqual(await litTeardown(['Trillion3D bloom'], { context: { effects } }), CLEAN)
})

// A bloom that changes method: the convolution's tables of factors, one for each length of line it
// transformed, stayed with the device's programs until the handle's sweep. The table of a length no
// longer drawn goes at the change of size, the last at the change of method.
test('a bloom gone from Gaussian to convolution and back gives its tables back at each change', async () => {
  const bloom = new Bloom()
  const effects = new EffectChain().add(bloom)
  const tables = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
  const lived = async (rt: WebgpuPagesRuntime, gpu: ReturnType<typeof fakeDevice>) => {
    const held = () =>
      gpu.buffers
        .filter(({ label, usage }) => label === 'Trillion3D bloom' && usage === tables)
        .filter((table) => !gpu.destroyed.includes(table))
        .map(({ size }) => size)
    // Images enough for the programs a change asks to land, and for what it retired to go.
    const settle = async () => {
      for (let k = 0; k < 4; k++) {
        await drawFrames(rt, 1)
        await rt.gpu.effects!.settled()
      }
    }
    bloom.convolution = { kernel: testKernel() }
    bloom.method = 'convolution'
    await settle()
    const wide = held()
    Object.assign(rt.context, { bloomResolutionShare: 25 })
    await settle()
    const narrow = held()
    bloom.method = 'gaussian'
    await settle()
    // Four bytes a value: the lines of 512 values, then of 256, then none.
    assert.deepEqual([wide, narrow, held()], [[2048], [1024], []])
  }
  const context: Partial<EngineContext> = { effects, viewport: [512, 512] }
  assert.deepEqual(await litTeardown(['Trillion3D bloom'], { context, lived }), CLEAN)
})

// A glass is a blended item, drawn through the transmission's stages: its records and its view's
// uniform go with the session.
test('a session drawn through a glass then torn down leaves nothing its teardown forgot', async () => {
  const kinds = ['Trillion3D blend item records', 'Trillion3D blend view uniform']
  assert.deepEqual(await litTeardown(kinds, { scene: quadScene(clearGlass()) }), CLEAN)
})

// A sky: the scene's air — its tables — and the sky module's clouds — their material —, given as
// the host gives the module's word (`applySkyToRuntime`).
test('a session under a sky then torn down leaves nothing its teardown forgot', async () => {
  const kinds = ['Trillion3D air transmittance', 'Trillion3D cloud material']
  const sky = {
    environment: { atmosphere: validateSceneAtmosphere(true) },
    given: (rt: WebgpuPagesRuntime) => applySkyToRuntime(rt, word({ clouds: true }), {} as never),
  }
  assert.deepEqual(await litTeardown(kinds, sky), CLEAN)
})

// A volumetric fog: its volume's frame and grid, built between the light lists and the lighting.
test('a session in a volumetric fog then torn down leaves nothing its teardown forgot', async () => {
  const fog = { environment: { fog: { baseDensity: 0.01, volumetric: true } } }
  assert.deepEqual(await litTeardown(['Trillion3D fog frame'], fog), CLEAN)
})

// A cube capture: what the captures make at the image's look — their cube array, the cube array of
// their distances, records and the depth bound where a face has none — and the rewrite of the surfaces their views draw rough,
// its block, go with the session (`releaseCubeCaptures`, `disposeSurfaceRewrite`).
test('a session with a cube capture then torn down leaves nothing its teardown forgot', async () => {
  const sceneCubeCapture = createSceneCubeCaptureStore()
  sceneCubeCapture.add({ id: 'hall' })
  const kinds = [
    'Trillion3D cube captures',
    'Trillion3D cube capture distances',
    'Trillion3D surface rewrite block',
  ]
  assert.deepEqual(await litTeardown(kinds, { context: { sceneCubeCapture } }), CLEAN)
})

// Clouds with no atmosphere: the stand-in air they read and its frame, written each image, are the
// session's, given back with the sky (`releaseSky`).
test('a session under clouds with no atmosphere then torn down leaves nothing its teardown forgot', async () => {
  const given = (rt: WebgpuPagesRuntime) =>
    applySkyToRuntime(rt, word({ clouds: true }), {} as never)
  assert.deepEqual(await litTeardown(['Trillion3D no air frame'], { given }), CLEAN)
})

// A glass drawn at half the image's size: the passes of the smaller layers — the depth at their
// size and the marks laid back — and their uniforms go with the session.
test('a session drawn through a smaller glass then torn down leaves nothing its teardown forgot', async () => {
  const kinds = ['Trillion3D translucency depth span', 'Trillion3D translucency responsive span']
  const context = { translucencyScreenPercentage: 50 }
  assert.deepEqual(await litTeardown(kinds, { context, scene: quadScene(clearGlass()) }), CLEAN)
})

// A glass drawn after the motion blur: the late composition's view uniform goes with the session.
test('a session drawn through a late glass then torn down leaves nothing its teardown forgot', async () => {
  const late = G.physicalSurface({
    ...{ color: 0xffffff, transparent: true, opacity: 0.5, translucencyPass: 'afterMotionBlur' },
  })
  const kinds = ['Trillion3D translucency late view']
  assert.deepEqual(await litTeardown(kinds, { scene: quadScene(late) }), CLEAN)
})

/** A refusal said by the step that throws. */
const FAILED = 'a release failed'

// A release of the blend that throws midway: the translucency's other passes still give their
// uniforms back; the one whose retire threw is the sweep's, nothing else is left retired.
test('a translucency pass whose release throws leaves the others given back', async () => {
  const rigged = (_: GPUDevice, ledger: GpuDeviceLedger) => {
    const retiring = ledger.retiring.bind(ledger)
    ledger.retiring = (resource, declared) => {
      if ((resource as GPUBuffer).label === 'Trillion3D translucency depth span')
        throw new Error(FAILED)
      return retiring(resource, declared)
    }
  }
  const scene = quadScene(clearGlass())
  const left = await litTeardown(['Trillion3D translucency responsive span'], {
    ...{ context: { translucencyScreenPercentage: 50 }, scene, rigged },
  })
  const forgotten = [{ label: 'Trillion3D translucency depth span', bytes: 16 }]
  assert.deepEqual(left, { never: [], forgotten, refused: FAILED, retired: 0 })
})

// The radiance mark's parameters destroyed, then a throw: its target and stand-ins still go.
test('a radiance mark whose first release throws gives back the rest', async () => {
  const rigged = (device: GPUDevice) => {
    const create = device.createBuffer.bind(device)
    device.createBuffer = (descriptor) => {
      const made = create(descriptor)
      if (descriptor.label !== 'Trillion3D translucent radiance mark parameters') return made
      const destroy = made.destroy.bind(made)
      made.destroy = () => (destroy(), assert.fail(FAILED))
      return made
    }
  }
  const kinds = ['Trillion3D translucent radiance mark parameters']
  const left = await litTeardown(kinds, { scene: quadScene(clearGlass()), rigged })
  assert.deepEqual(left, { never: [], forgotten: [], refused: FAILED, retired: 0 })
})
