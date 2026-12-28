// The front pass's stage is swapped in (`compiledOrSwapped`): one still compiling before the
// session's first image is asked, the first image waiting for it, as before; after it — a world that
// turns the water on later, the stage of more outputs wanted — it is started with no frame held, no
// front pass drawn until it lands, and its landing draws the view again: the image never freezes
// for the front stage's compile. A stage of real culls (`stageOfCulls`) says it compiles still
// (`pending`), so a page's read right after the switch waits for it (`swapsSettled`) and its landing
// is told.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { noteFirstImage, swapsSettled } from '../lighting/deferred/compileLedger.ts'
import { gatedDevice, NO_GATE } from '../lighting/deferred/gatedDevice.fixture.ts'
import { triangle } from '../lighting/deferred/fullscreen.fixture.ts'
import { stageOfCulls } from './radianceMarkStage.ts'
import type { WebgpuPagesRuntime } from '../frame/backend/runtime.ts'
import { createFrontLayer } from '../lighting/reflections/frontLayer.ts'
import { DEPTH_FORMAT } from '../scene/targetFormats.ts'
import { encodeFrontPass } from './frontPass.ts'
import { unusedEncoder } from './blendItems.fixture.ts'
import { turns } from '../../../../tests/kit/turns.ts'

/** A front stage that compiles until `land` is called: its asks and starts counted. */
function compilingSet() {
  let land = () => {}
  const landing = new Promise<void>((done) => (land = done))
  const set = {
    ready: false,
    pending: false,
    label: 'Trillion3D front stage',
    asked: 0,
    started: 0,
    ask: () => void set.asked++,
    start() {
      set.started++
      set.pending = true
    },
    prepare: () => landing.then(() => void Object.assign(set, { ready: true, pending: false })),
    at: () => undefined,
  }
  return { set, land: () => land() }
}

/** A runtime whose front pass is wanted for one transparent, its stage `set`, its landings told to
 *  `gate`. */
const frontRt = (set: object, gate: object) =>
  ({
    run: { frame: 3, gate },
    gpu: {
      reflection: { front: { wanted: true }, settings: () => ({ frontLayer: true }) },
      depthTexture: {},
    },
    vis: { gpuHiz: {}, blendPipelines: { front: () => set, water: undefined } },
    blendState: {
      runCount: 1,
      blendGpu: [{}],
      retiredItems: 0,
      frontLit: false,
      frontOutputs: 1,
      waterItems: [],
    },
    context: {},
    setup: { translucentShadow: { quality: 0 } },
  }) as unknown as WebgpuPagesRuntime

test("before the session's first image the front stage is asked, the first image waiting for it", () => {
  const { device } = fakeDevice()
  const { set } = compilingSet()
  encodeFrontPass(frontRt(set, NO_GATE), device, unusedEncoder())
  assert.deepEqual([set.asked, set.started], [1, 0])
})

test('after it the front stage is started with no frame held, no front pass drawn, and its landing draws the view again', async () => {
  const { device } = fakeDevice()
  noteFirstImage(device)
  const { set, land } = compilingSet()
  const gate = { told: 0, resourcesChanged: () => void gate.told++ }
  assert.equal(encodeFrontPass(frontRt(set, gate), device, unusedEncoder()), undefined)
  assert.deepEqual([set.asked, set.started], [0, 1], 'started, not asked')
  land()
  await turns(1)
  assert.equal(gate.told, 1, 'landed: the view drawn again')
})

test("a stage of real culls still compiling after the first image is followed: a page's read waits for it, and resolves once it landed", async () => {
  const gpu = gatedDevice()
  noteFirstImage(gpu.device)
  const culls = ['front near', 'front far', 'front none'].map(triangle)
  const set = stageOfCulls(gpu.device, () => culls, 'Trillion3D front stage')
  const gate = { told: 0, resourcesChanged: () => void gate.told++ }
  encodeFrontPass(frontRt(set, gate), gpu.device, unusedEncoder())
  assert.equal(set.pending, true, 'its culls compile')
  const read = swapsSettled(gpu.device)
  assert.ok(read, 'a read right after the switch waits for the stage')
  let settled = false
  void read.then(() => (settled = true))
  await turns(1)
  assert.equal(settled, false, 'not before it landed')
  await gpu.land()
  await read
  assert.deepEqual([set.ready, gate.told], [true, 1], 'landed, told once')
})

test('while the stage of a sun that comes to project compiles, the front pass draws with the plain one, never skipped (#1679)', () => {
  const { device } = fakeDevice()
  noteFirstImage(device)
  const { set: shaded } = compilingSet()
  const plain = { ...compilingSet().set, ready: true }
  let drawn = 0
  const rt = frontRt(shaded, NO_GATE) as unknown as Record<string, Record<string, unknown>>
  // A sun casts and its shadow is traced: the pass wants the shaded set, which compiles.
  Object.assign(rt, {
    setup: { translucentShadow: { quality: 1 } },
    lights: { store: { unlit: false, shadowedSuns: 1 }, pagedShadow: {}, buffer: {} },
    views: { active: { overrides: { lighting: true } } },
  })
  rt.vis.blendPipelines = { front: (_: number, __: boolean, on: boolean) => (on ? shaded : plain) }
  rt.vis.gpuHiz = { front: () => void drawn++ }
  encodeFrontPass(rt as unknown as WebgpuPagesRuntime, device, unusedEncoder())
  assert.equal(shaded.started, 1, 'the shaded set started')
  assert.equal(drawn, 1, 'the pass goes on with the plain set')
})

test('a layer whose shadow is traced while no sun casts draws no front pass: nothing reads its depth alone', () => {
  const { device } = fakeDevice()
  noteFirstImage(device)
  const plain = { ...compilingSet().set, ready: true }
  let drawn = 0
  const passes = (shadowedSuns: number) => {
    const rt = frontRt(plain, NO_GATE)
    Object.assign(rt, {
      setup: { translucentShadow: { quality: 1 } },
      lights: { store: { unlit: false, shadowedSuns }, pagedShadow: {}, buffer: {} },
      views: { active: { overrides: { lighting: true } } },
    })
    Object.assign(rt.gpu.reflection!, { settings: () => ({ frontLayer: false }) })
    Object.assign(rt.vis, { gpuHiz: { front: () => void drawn++ } })
    encodeFrontPass(rt, device, unusedEncoder())
    return drawn
  }
  assert.equal(passes(0), 0)
  assert.equal(passes(1), 1, 'a sun projects onto it')
})

test('the front layer takes the whole depth of the scene, whatever part of it the view covers', () => {
  const { device } = fakeDevice()
  const front = createFrontLayer(device, 64, 48, true)
  const rt = frontRt({ ...compilingSet().set, ready: true }, NO_GATE)
  const depthTexture = device.createTexture({
    size: [64, 48],
    format: DEPTH_FORMAT,
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
  })
  // The pass ends where the layer begins, after the copy.
  const begin = () => {
    throw new Error('begun')
  }
  const drawn = { depth: front.depth, wanted: true, begin }
  Object.assign(rt.gpu, { depthTexture, targetSize: [64, 43], allocatedSize: [64, 48] })
  Object.assign(rt.gpu.reflection!, { front: drawn })
  Object.assign(rt.vis, { gpuHiz: { front: () => ({}) } })
  const encoder = device.createCommandEncoder(),
    sizes: unknown[] = [],
    copy = encoder.copyTextureToTexture.bind(encoder)
  encoder.copyTextureToTexture = (from, to, size) => (sizes.push(size), copy(from, to, size))
  assert.throws(() => encodeFrontPass(rt, device, encoder), /begun/)
  assert.deepEqual(sizes, [[64, 48]])
})
