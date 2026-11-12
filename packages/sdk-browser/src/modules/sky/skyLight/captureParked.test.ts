// The FPS rule over the backdrop: a real-time capture whose sky is the backdrop is made again only as
// what its faces read moves — the picture, the fog, the clouds, the sun, the place —, never as the
// camera moves (counted: nothing drawn, nothing dispatched), nor as the world's clock runs under
// clouds that neither drift nor storm; and a picture written into a specified
// cubemap given no cube (a film) is made again on the capture's slices, the ready cube read meanwhile.
// Made whole at each image, a look that moves at each begins the bounce's light at none of them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { resolveCloudPart, type CloudPart } from '../../../../../sdk-core/src/modules/sky/clouds.ts'
import { DEFAULT_SKY_QUALITY } from '../../../../../sdk-core/src/modules/sky/quality.ts'
import { DEFAULT_AIR_SHAPE } from '../../../lighting/atmosphere/shape.ts'
import { createSkyLightCapture } from './capture.ts'
import type { SkyLightBackdrop, SkyLightInputs } from './captureInputs.ts'
import { skyLightInput } from './skyLightInput.fixture.ts'

/** A turn of the loop the programs compile in. */
const settle = () => new Promise((done) => setImmediate(done))

/** A capture of a light of `light` over the backdrop, sliced a face a frame (or whole at each,
 *  `sliced` false), on a recording device; `landed` hears the cubes it tells. */
function capturing(light: Record<string, unknown>, { sliced = true, landed = () => {} } = {}) {
  const kit = fakeDevice()
  const { device } = kit
  const capture = createSkyLightCapture(device, () => {}, DEFAULT_AIR_SHAPE, landed)
  const base = skyLightInput(device, {})
  const part = {
    ...base.part,
    light: { ...base.part.light, affectsWorld: true, mobility: 'movable', ...light },
    quality: {
      ...base.part.quality,
      skyLightRealTimeCapture: true,
      skyLightTimeSlicing: sliced,
      skyLightFacesPerFrame: 1,
      skyLightCloudDivider: 2,
      skyLightCaptureSupersample: 1,
    },
  }
  const view = device
    .createTexture({
      size: { width: 8, height: 4 },
      format: 'rgba16float',
      usage: GPUTextureUsage.TEXTURE_BINDING,
    })
    .createView()
  const shown: SkyLightBackdrop = { view, version: 1, turn: [0, 1], scale: 1 }
  /** One frame of `backdrop` and of what lies over it (`over`), a new object each as a frame makes. */
  const frame = async (backdrop = shown, over: Partial<SkyLightInputs> = {}) => {
    const input = { ...base, width: 16, position: [0, 0, 0], atmosphere: true, part, lit: 1 }
    capture.encode(device.createCommandEncoder(), {
      ...input,
      backdrop,
      ...over,
    } as unknown as SkyLightInputs)
    await settle()
  }
  /** What the device was asked to do: draws and dispatches. */
  const work = () => kit.draws.length + kit.dispatches.length
  return { kit, capture, shown, frame, work, base, part }
}

// Nothing a frame for a world without a backdrop: a real-time capture shown none reads nothing of what
// would lie over one (`captureLook.ts`).
test('a real-time capture shown no backdrop looks at nothing over one; shown one, at what lies over it', () => {
  const { kit, capture, shown, base, part } = capturing({ realTimeCapture: true })
  let looked = 0
  const encode = (backdrop?: SkyLightBackdrop) => {
    const input = { ...base, width: 16, position: [0, 0, 0], atmosphere: true, part, backdrop }
    // The scene's lights are read by the look alone: counted, they tell it was looked at.
    Object.defineProperty(input, 'lit', { get: () => (looked++, 1) })
    capture.encode(kit.device.createCommandEncoder(), input as unknown as SkyLightInputs)
  }
  for (let at = 0; at < 3; at++) encode()
  assert.equal(looked, 0, 'no backdrop: nothing of it looked at')
  encode(shown)
  assert.equal(looked, 1, 'a backdrop: what lies over it held')
  capture.dispose()
})

test('a still sky over the backdrop is captured no more as the camera moves; what lies over it moving captures again', async () => {
  const { capture, frame, work } = capturing({ realTimeCapture: true })
  for (let tries = 0; tries < 40 && !capture.ready; tries++) await frame()
  for (let at = 0; at < 40; at++) await frame()
  assert.equal(capture.owed, false, 'its cubes made whole of it')
  const before = work()
  for (let at = 0; at < 30; at++) await frame()
  assert.equal(work(), before, 'the camera moves, nothing its faces read does: nothing captured')
  await frame(undefined, { lit: 2 })
  assert.ok(work() > before, 'the sun or the fog moved: captured again')
  assert.equal(capture.owed, true, 'the view drawn on until its cubes show it')
  for (let at = 0; at < 60; at++) await frame(undefined, { lit: 2 })
  assert.equal(capture.owed, false)
  const still = work()
  await frame(undefined, { lit: 2, position: [0, 1, 0] })
  assert.ok(work() > still, 'the light moved: captured again')
  capture.dispose()
})

// Made whole at each image (not sliced), a real-time cube over the backdrop follows what lies over
// it moving at each image — the clouds' drift, the eye's adaptation — as a light without a backdrop
// follows its sky: the bounce's light is begun again for the picture handed again, never at each
// image of a look that moves at each, where it was begun again at every image while it moved.
test('made whole at each image over the backdrop, a real-time cube tells the picture written once, never a look that moves at each image', async () => {
  let landings = 0
  const { capture, shown, frame } = capturing(
    { realTimeCapture: true },
    { sliced: false, landed: () => landings++ },
  )
  for (let tries = 0; tries < 40 && !capture.ready; tries++) await frame()
  for (let at = 0; at < 40; at++) await frame()
  assert.equal(capture.owed, false, 'its cube made whole of it')
  const rested = landings
  for (let at = 0; at < 10; at++) await frame()
  assert.equal(landings, rested, 'at rest: nothing told')
  for (let at = 0; at < 10; at++) await frame(undefined, { lit: 2 + at })
  assert.equal(landings, rested, 'the sun or the fog moving at each image: followed, never told')
  const written = { ...shown, version: 2 }
  await frame(written)
  assert.equal(landings, rested + 1, 'a picture written: told once, in its image')
  for (let at = 0; at < 10; at++) await frame(written)
  assert.equal(landings, rested + 1, 'at rest again: nothing')
  capture.dispose()
})

// Clouds that neither drift nor storm are the same at every time (`cloudMaterialReadsTime`): the
// world's clock moving at each image moves nothing the faces read, so a still view comes to rest,
// sliced or made whole at each image; clouds that drift or storm are made again as the clock moves.
test('over the backdrop, clouds that neither drift nor storm are captured no more as the world’s clock runs; drifting or storming, they are followed', async () => {
  for (const sliced of [true, false]) {
    let landings = 0
    const { capture, frame, work } = capturing(
      { realTimeCapture: true },
      { sliced, landed: () => landings++ },
    )
    let time = 0
    /** An image of the clouds of `part`, the world's clock moved by an image unless `paused`. */
    const image = (part: CloudPart, paused = false) =>
      frame(undefined, { clouds: { part, time: paused ? time : (time += 1 / 60) } as never })
    const partOf = (fields: Readonly<Record<string, unknown>>) =>
      resolveCloudPart(fields, DEFAULT_SKY_QUALITY)
    const drifting = partOf({})
    for (let tries = 0; tries < 40 && !capture.ready; tries++) await image(drifting, true)
    // A wind of no scale, then one along no axis: neither carries the clouds.
    for (const wind of [
      [1, 1, 0.5, 0],
      [0, 0, 0, 0.333333],
    ]) {
      const still = partOf({ wind })
      for (let at = 0; at < 60; at++) await image(still)
      assert.equal(capture.owed, false, 'still clouds: their cubes made whole as the clock runs')
      const before = work(),
        rested = landings
      for (let at = 0; at < 30; at++) await image(still)
      assert.equal(work(), before, 'the clock runs, the clouds stand: nothing captured')
      assert.equal(landings, rested, 'the bounce’s light begun at none of the images')
    }
    const timed = [
      ['drift', drifting],
      ['storm', partOf({ wind: [0, 0, 0, 0], stormAmount: 1 })],
    ] as const
    for (const [name, part] of timed) {
      for (let at = 0; at < 60; at++) await image(part, true)
      assert.equal(capture.owed, false, `${name}, a paused world: its cubes made whole`)
      const stood = work()
      await image(part)
      assert.ok(work() > stood, `${name}: the clock moved, the clouds with it: captured again`)
      assert.equal(capture.owed, sliced, `${name}: sliced, drawn on until its cubes show it`)
    }
    capture.dispose()
  }
})

test('a film written into a specified cubemap given no cube is made again on the slices, the ready cube read meanwhile', async () => {
  const { kit, capture, shown, frame } = capturing({
    sourceType: 'specifiedCubemap',
    realTimeCapture: false,
    skyDistanceThreshold: 150000,
    sourceCubemapAngle: 0,
  })
  const copies = () => kit.draws.filter((draw) => draw.fragment === 'copyPanoramaFaceMain').length
  for (let tries = 0; tries < 40 && !capture.read(); tries++) await frame()
  assert.equal(copies(), 6, 'another picture: made whole in its frame')
  for (let at = 0; at < 3; at++) await frame()
  assert.equal(copies(), 6, 'at rest: nothing')
  const layer = capture.read()!.layer
  const written = { ...shown, version: 2 }
  await frame(written)
  assert.equal(copies(), 7, 'a write: one face a frame, not the whole cube')
  assert.equal(capture.owed, true, 'the view drawn on while it is made')
  assert.equal(capture.read()!.layer, layer, 'the ready cube read meanwhile')
  for (let at = 0; at < 60 && capture.owed; at++) await frame(written)
  assert.equal(capture.owed, false)
  assert.ok(copies() >= 18, 'the cubes that show it made')
  const made = copies()
  for (let at = 0; at < 5; at++) await frame(written)
  assert.equal(copies(), made, 'at rest again: nothing')
  capture.dispose()
})
