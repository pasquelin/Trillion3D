// The front pass's stage is swapped in (`compiledOrSwapped`): one still compiling before the
// session's first image is asked, the first image waiting for it, as before; after it — a world that
// turns the water on later, the stage of more outputs wanted — it is started with no frame held, no
// front pass drawn until it lands, and its landing draws the view again: the image never freezes
// for the front stage's compile.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { noteFirstImage } from '../lighting/deferred/compileLedger.ts'
import type { WebgpuPagesRuntime } from '../frame/backend/runtime.ts'
import { encodeFrontPass } from './frontPass.ts'

/** An encoder any use of which throws: no front pass is encoded while its stage compiles. */
const unusedEncoder = () =>
  new Proxy(
    {},
    {
      get: () => {
        throw new Error('the encoder is used')
      },
    },
  ) as GPUCommandEncoder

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
  }) as unknown as WebgpuPagesRuntime

test("before the session's first image the front stage is asked, the first image waiting for it", () => {
  const { device } = fakeDevice()
  const { set } = compilingSet()
  encodeFrontPass(frontRt(set, { resourcesChanged() {} }), device, unusedEncoder())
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
  await new Promise((settled) => setImmediate(settled))
  assert.equal(gate.told, 1, 'landed: the view drawn again')
})
