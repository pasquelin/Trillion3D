// The sampled lighting's programs swapped in: the kit's kernels (`imageReady`), the light power's
// pass (`createLightPower`) and the volume's (`volumePassReady`), started at their making. The
// session's first image waits for them; after it no frame does — the image lit without the sampled
// lighting, the lights walked by the passes it leaves —, a page's read waits for them and their
// landing draws the view again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { CLEAR_RESOLVED_ENTRY } from './clearResolvedWgsl.ts'
import { sampledView } from './sampledView.fixture.ts'
import { gatedDevice } from '../../lighting/deferred/gatedDevice.fixture.ts'
import {
  noteFirstImage,
  pipelinesCompiling,
  swapsSettled,
  type LandingGate,
} from '../../lighting/deferred/compileLedger.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { createLightPower, type LightPowerImage } from './lightPower.ts'
import { createVolumePrograms, volumePassReady, type VolumePassInputs } from './volumeProgram.ts'
import { createSampledLights } from './sampledLights.ts'

/** Some turns of the event loop: the compiles not held land in them. */
async function turns() {
  for (let k = 0; k < 20; k++) await new Promise((resolve) => setImmediate(resolve))
}

/** A frame gate that keeps what it is told. */
const telling = () => {
  const told: number[] = []
  const gate: LandingGate = { resourcesChanged: (cause) => void told.push(cause) }
  return { told, gate }
}

test("the kit's kernels made after the session's first image hold no frame: no sampled light until they land, a page's read waiting for them and their landing drawing the view again", async () => {
  const { device, image, land, told } = sampledView(CLEAR_RESOLVED_ENTRY)
  noteFirstImage(device)
  // Was: each kernel asked by `get` at every image, the frames held on them.
  assert.equal(image(2), false, 'compiling: the image is lit without the sampled lighting')
  assert.equal(pipelinesCompiling(device), false, 'no frame waits for them')
  assert.ok(swapsSettled(device), "a page's read waits for them")
  await turns()
  assert.equal(image(3), false, 'the held kernel still compiles')
  land()
  await turns()
  assert.equal(image(4), true, 'landed: the image is lit by the sampled lighting')
  assert.ok(told.length > 0, 'their landing draws the view again')
  assert.ok(
    told.every((cause) => cause === CAUSE.programLanded),
    'told as programs landed',
  )
  assert.equal(swapsSettled(device), undefined, 'nothing left for a read to wait for')
})

test("the light power's pass made after the session's first image holds no frame: no ratios until it lands, its landing drawing the view again", async () => {
  const { device, land } = gatedDevice()
  const { told, gate } = telling()
  const power = createLightPower(device, () => {})
  noteFirstImage(device)
  const input = { image: 1, gate } as LightPowerImage
  // Was: asked at its making and read by `get`, the frames held on it.
  assert.equal(power.encode(device.createCommandEncoder(), input), undefined, 'compiling: none')
  assert.equal(pipelinesCompiling(device), false, 'no frame waits for it')
  assert.ok(swapsSettled(device), "a page's read waits for it")
  await land()
  assert.deepEqual(told, [CAUSE.programLanded], 'its landing draws the view again, once')
  assert.equal(swapsSettled(device), undefined, 'nothing left for a read to wait for')
})

test("the volume's programs made after the session's first image hold no frame: the readers walk the lights until they land", async () => {
  const { device, land } = gatedDevice()
  const { told, gate } = telling()
  const programs = createVolumePrograms(device, () => {})
  const inputs = {} as VolumePassInputs
  noteFirstImage(device)
  // Was: asked at their making, the frames held on them.
  assert.equal(volumePassReady(device, programs, inputs, gate), false, 'compiling: no pass')
  assert.equal(pipelinesCompiling(device), false, 'no frame waits for them')
  assert.ok(swapsSettled(device), "a page's read waits for them")
  await land()
  assert.equal(volumePassReady(device, programs, inputs, gate), true, 'landed: the pass runs')
  assert.deepEqual(
    told,
    [CAUSE.programLanded, CAUSE.programLanded],
    "the sampling's and the hash's landing each draw the view again, once",
  )
})

test("the session's first image waits for the volume's programs", async () => {
  const { device, land } = gatedDevice()
  const { told, gate } = telling()
  const programs = createVolumePrograms(device, () => {})
  assert.equal(volumePassReady(device, programs, {} as VolumePassInputs, gate), false)
  assert.equal(pipelinesCompiling(device), true, 'the first image is built with the volume')
  await land()
  assert.equal(pipelinesCompiling(device), false)
  assert.equal(told.length, 0, 'no image drew without them: nothing to draw again')
})

/** The kit's pack of the nearest translucent layer's light on `device`, through a view's state,
 *  its landing told `gate`: whether it packed. */
function frontPack(device: GPUDevice, gate: LandingGate) {
  const kit = createSampledLights(device, () => {})
  const state = kit.newState()
  const view = {} as GPUTextureView
  const encoder = device.createCommandEncoder()
  return () => kit.packFrontLight(state, encoder, view, view, view, [8, 8], gate)
}

test("the front light's pack made after the session's first image holds no frame: the layer's lights walked by the blend until it lands, its landing drawing the view again", async () => {
  const { device, land } = gatedDevice()
  const { told, gate } = telling()
  const pack = frontPack(device, gate)
  noteFirstImage(device)
  // Was: its kernel read by `get` at every image, the frames held on it.
  assert.equal(pack(), false, 'compiling: nothing packed, the image says so to the blend')
  assert.equal(pipelinesCompiling(device), false, 'no frame waits for it')
  assert.ok(swapsSettled(device), "a page's read waits for it")
  await land()
  assert.deepEqual(told, [CAUSE.programLanded], 'its landing draws the view again, once')
  assert.equal(swapsSettled(device), undefined, 'nothing left for a read to wait for')
})

test("the session's first image waits for the front light's pack", async () => {
  const { device, land } = gatedDevice()
  const { told, gate } = telling()
  const pack = frontPack(device, gate)
  assert.equal(pack(), false)
  assert.equal(pipelinesCompiling(device), true, 'the first image is built with it')
  await land()
  assert.equal(pipelinesCompiling(device), false)
  assert.equal(told.length, 0, 'no image drew without it: nothing to draw again')
})
