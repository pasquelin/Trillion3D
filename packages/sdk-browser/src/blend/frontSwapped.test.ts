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
