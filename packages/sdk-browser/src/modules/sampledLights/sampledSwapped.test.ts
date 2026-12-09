// The sampled lighting's programs swapped in: the kit's kernels (`imageReady`), the light power's
// pass (`createLightPower`) and the volume's (`volumePassReady`), started at their making. The
// session's first image waits for them; after it no frame does — the image lit without the sampled
// lighting, the lights walked by the passes it leaves —, a page's read waits for them and their
// landing draws the view again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { CLEAR_RESOLVED_ENTRY } from './clearResolvedWgsl.ts'
import { sampledView } from './sampledView.fixture.ts'
import { gatedDevice, tellingGate } from '../../lighting/deferred/gatedDevice.fixture.ts'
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

/** A program made on `device`, its landing told `gate`: the ask an image makes of it. */
type Asked = (device: GPUDevice, gate: LandingGate) => () => unknown

/** The light power's pass, asked for an image's ratios. */
const lightPower: Asked = (device, gate) => {
  const power = createLightPower(device, () => {})
  const input = { image: 1, gate } as LightPowerImage
  return () => power.encode(device.createCommandEncoder(), input)
}

/** The volume's programs, asked whether the pass runs. */
const volumePass: Asked = (device, gate) => {
  const programs = createVolumePrograms(device, () => {})
  return () => volumePassReady(device, programs, {} as VolumePassInputs, gate)
}

/** The kit's pack of the nearest translucent layer's light on `device`, through a view's state,
 *  its landing told `gate`: whether it packed. */
function frontPack(device: GPUDevice, gate: LandingGate) {
  const kit = createSampledLights(device, () => {})
  const state = kit.newState()
  const view = {} as GPUTextureView
  const encoder = device.createCommandEncoder()
  return () => kit.packFrontLight(state, encoder, view, view, view, [8, 8], gate)
}

// Each case: a program made after the session's first image, and what its ask gives compiling.
for (const [name, asked, compiling] of [
  [
    "the light power's pass made after the session's first image holds no frame: no ratios until it lands, its landing drawing the view again",
    lightPower,
    undefined,
  ],
  [
    "the front light's pack made after the session's first image holds no frame: the layer's lights walked by the blend until it lands, its landing drawing the view again",
    frontPack,
    false,
  ],
] as const)
  test(name, async () => {
    const { device, land } = gatedDevice()
    const gate = tellingGate()
    const ask = asked(device, gate)
    noteFirstImage(device)
    // Was: asked by `get` at every image, the frames held on it.
    assert.equal(ask(), compiling, 'compiling: none')
    assert.equal(pipelinesCompiling(device), false, 'no frame waits for it')
    assert.ok(swapsSettled(device), "a page's read waits for it")
    await land()
    assert.deepEqual(gate.told, [CAUSE.programLanded], 'its landing draws the view again, once')
    assert.equal(swapsSettled(device), undefined, 'nothing left for a read to wait for')
  })

test("the volume's programs made after the session's first image hold no frame: the readers walk the lights until they land", async () => {
  const { device, land } = gatedDevice()
  const gate = tellingGate()
  const { told } = gate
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

// Each case: a program the session's first image waits for.
for (const [name, asked] of [
  ["the session's first image waits for the volume's programs", volumePass],
  ["the session's first image waits for the front light's pack", frontPack],
] as const)
  test(name, async () => {
    const { device, land } = gatedDevice()
    const gate = tellingGate()
    assert.equal(asked(device, gate)(), false)
    assert.equal(pipelinesCompiling(device), true, 'the first image is built with it')
    await land()
    assert.equal(pipelinesCompiling(device), false)
    assert.equal(gate.told.length, 0, 'no image drew without it: nothing to draw again')
  })
