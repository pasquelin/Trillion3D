// The FPS rule over the backdrop: a real-time capture whose sky is the backdrop is made again only as
// what its faces read moves — the picture, the fog, the clouds, the sun, the place —, never as the
// camera moves (counted: nothing drawn, nothing dispatched), nor as the world's clock runs under
// clouds that neither drift nor storm or that it keeps out; and a picture written into a specified
// cubemap given no cube (a film) is made again on the capture's slices, the ready cube read meanwhile.
// Made whole at each image, a look that moves at each begins the bounce's light at none of them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { resolveCloudPart, type CloudPart } from '../../../../../sdk-core/src/modules/sky/clouds.ts'
import { DEFAULT_SKY_QUALITY } from '../../../../../sdk-core/src/modules/sky/quality.ts'
import { airlessAirOf } from '../../../lighting/atmosphere/airless.ts'
import { DEFAULT_AIR_SHAPE } from '../../../lighting/atmosphere/shape.ts'
import { createFogStandIns } from '../../../lighting/fog/read.ts'
import { materialEntries } from '../clouds/materialEntries.fixture.ts'
import { createSkyLightCapture } from './capture.ts'
import type { SkyLightBackdrop, SkyLightInputs } from './captureInputs.ts'
import { skyLightInput } from './skyLightInput.fixture.ts'
import { CUBE_FACES, TIME_SLICE_COUNT } from './layout.ts'
import type { CubeBarrier } from './schedule.ts'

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

/** The label of the pass that traces a face's clouds (`captureFaces.ts`). */
const TRACED = 'Trillion3D sky light clouds'
const WHITE = [1, 1, 1]

/** The clouds part of `fields`, at the default quality. */
const cloudsOf = (fields: Readonly<Record<string, unknown>>) =>
  resolveCloudPart(fields, DEFAULT_SKY_QUALITY)

/** What a frame hands of the clouds of `part` at the world's `time`, over `base`'s device: the
 *  material's bindings, a blue noise and the air they are told of, with the fog and the volumes of
 *  the haze, so that the capture traces them where the part keeps them in it (`capturedClouds`). */
function cloudsOver(device: GPUDevice, base: SkyLightInputs) {
  const { material } = materialEntries(device)
  const blueNoise = device
    .createTexture({
      size: { width: 4, height: 4 },
      format: 'rgba16float',
      usage: GPUTextureUsage.TEXTURE_BINDING,
    })
    .createView()
  const air = { ...base.air!, volumes: airlessAirOf(device).volumes }
  const fog = createFogStandIns(device).read
  const told = { airPresent: true, lightScales: [WHITE, WHITE] }
  return (part: CloudPart, time: number) =>
    ({ air, fog, clouds: { part, material, blueNoise, time, air: told } }) as never
}

// The clouds' time moves the faces only where the capture draws the clouds and they drift or storm
// (`capturedClouds`, `cloudMaterialReadsTime`): clouds that stand, or that the capture keeps out,
// let a still view come to rest as the world's clock runs, sliced or made whole at each image;
// switched into the capture, drifting clouds are made again once, then as the clock moves.
test('over the backdrop, clouds that stand or that the capture keeps out are captured no more as the world’s clock runs; drifting or storming in it, they are followed', async () => {
  for (const sliced of [true, false]) {
    let landings = 0
    const { kit, capture, frame, work, base } = capturing(
      { realTimeCapture: true },
      { sliced, landed: () => landings++ },
    )
    const over = cloudsOver(kit.device, base)
    let time = 0
    /** An image of the clouds of `part`, the world's clock moved by an image unless `paused`. */
    const image = (part: CloudPart, paused = false) =>
      frame(undefined, over(part, paused ? time : (time += 1 / 60)))
    const traces = () => kit.computePasses.filter(({ label }) => label === TRACED).length
    const stills = [
      ['no wind scale', cloudsOf({ wind: [1, 1, 0.5, 0] })],
      ['no wind axis', cloudsOf({ wind: [0, 0, 0, 0.333333] })],
      ['kept out of the capture', cloudsOf({ inSkyCapture: false })],
    ] as const
    for (let tries = 0; tries < 40 && !capture.ready; tries++) await image(stills[0][1], true)
    for (const [name, part] of stills) {
      for (let at = 0; at < 60; at++) await image(part)
      assert.equal(capture.owed, false, `${name}: its cubes made whole as the clock runs`)
      const before = work(),
        rested = landings
      for (let at = 0; at < 30; at++) await image(part)
      assert.equal(work(), before, `${name}: the clock runs, nothing captured`)
      assert.equal(landings, rested, `${name}: the bounce’s light begun at none of the images`)
    }
    assert.ok(traces() > 0, 'the clouds that stand in the capture traced in its faces')
    const timed = [
      ['drift', cloudsOf({})],
      ['storm', cloudsOf({ wind: [0, 0, 0, 0], stormAmount: 1 })],
    ] as const
    for (const [name, part] of timed) {
      const switched = work()
      await image(part, true)
      assert.ok(work() > switched, `${name}: switched into the capture, captured again`)
      for (let at = 0; at < 60; at++) await image(part, true)
      assert.equal(capture.owed, false, `${name}, a paused world: its cubes made whole`)
      const stood = work()
      for (let at = 0; at < 30; at++) await image(part, true)
      assert.equal(work(), stood, `${name}, a paused world: captured once`)
      await image(part)
      assert.ok(work() > stood, `${name}: the clock moved, the clouds with it: captured again`)
      assert.equal(capture.owed, sliced, `${name}: sliced, drawn on until its cubes show it`)
    }
    capture.dispose()
  }
})

// A sun slider dragged over a backdrop whose clouds drift: each image owes the cubes, and the drift
// renews the debt at each. A page's read right after the drag stops waits for the cube begun after
// the last position (`awaited`: the cube under way where it was begun at it, else the next), and no more: the drift
// alone raises nothing a barrier draws for. Before, a move made while a debt was paid raised nothing,
// and the drift never let the debt fall to none: the read ended on a cube of an earlier position.
test('over drifting clouds, a page read after a drag waits for the cube that holds its last position, and no more', async () => {
  const { kit, capture, frame, base } = capturing({ realTimeCapture: true })
  const over = cloudsOver(kit.device, base)
  const clouds = cloudsOf({})
  let time = 0
  /** An image of the drifting clouds, the world's clock moved by an image, the sun at `lit`. */
  const image = (lit: number) =>
    frame(undefined, { ...(over(clouds, (time += 1 / 60)) as object), lit })
  for (let tries = 0; tries < 40 && !capture.ready; tries++) await image(1)
  for (let at = 0; at < 120; at++) await image(1)
  assert.equal(capture.owed, true, 'the drift owes the view at rest at each image')
  assert.equal(capture.awaited(new Map()), false, 'the drift alone: no barrier image')
  // The drag: a sun moved at each image.
  for (let at = 0; at < 5; at++) await image(2 + at)
  // Its last position, then the drag stopped, the clouds drifting on.
  await image(7)
  const last = capture.schedule.changes
  const read: CubeBarrier = new Map()
  assert.equal(capture.awaited(read), true, 'the last position awaited by a barrier')
  let images = 0
  for (; capture.awaited(read) && images < 200; images++) await image(7)
  assert.equal(capture.awaited(read), false, `ended as the clouds drift: ${images} images`)
  const { stamps, ready, changes } = capture.schedule
  assert.ok(
    stamps[ready] >= last,
    `the ready cube begun at the last position: ${stamps[ready]} of ${last}`,
  )
  assert.equal(changes, last, 'the drift alone counted nothing since')
  capture.dispose()
})

/** The images two cubes take at a face a frame: the most a barrier draws for one read. */
const TWO_CUBES = 2 * (TIME_SLICE_COUNT + 2 * CUBE_FACES)

// A page moving the sun at each image, or a video playing behind the capture (a film's frame, the
// same picture written again): what the faces read moves at every image, and the world's loop draws
// images during a barrier's own waits on the device. A page's read ends on the cube that holds the
// sky as it was when the read began. Before, each move raised the cubes a barrier draws for again,
// and a page's flush never ended.
test('a barrier under a sun moved or a film written at each image ends on the cube of its first answer', async () => {
  for (const moving of ['sun', 'film'] as const) {
    const { capture, shown, frame } = capturing({ realTimeCapture: true })
    for (let tries = 0; tries < 40 && !capture.ready; tries++) await frame()
    for (let at = 0; at < 60; at++) await frame()
    assert.equal(capture.owed, false, `${moving}: its cubes made whole`)
    let at = 1
    const image = () =>
      moving === 'sun' ? frame(undefined, { lit: ++at }) : frame({ ...shown, version: ++at })
    await image()
    const read: CubeBarrier = new Map()
    assert.equal(capture.awaited(read), true, `${moving}: the read begins on a sky that moved`)
    let images = 0
    for (; capture.awaited(read) && images < 200; images++) await image()
    assert.ok(images <= TWO_CUBES, `${moving}: ended within two cubes, ${images} images`)
    assert.equal(capture.owed, true, `${moving}: still moving, the view at rest drawn on`)
    capture.dispose()
  }
})

// A still picture written into the backdrop's texture while the clouds drift — the cubes owed at
// each image —: a page's read after it waits for the cube that holds it. Before, any write of the
// same texture was taken for a film's frame, a debt the images renew, counted only while none was
// owed: under drifting clouds the write raised nothing, and the read ended on a cube lit by the old
// picture.
test('over drifting clouds, a still picture written into the backdrop is awaited by a page read', async () => {
  const { kit, capture, shown, frame, base } = capturing({ realTimeCapture: true })
  const over = cloudsOver(kit.device, base)
  const clouds = cloudsOf({})
  let time = 0
  /** An image of `backdrop` under the drifting clouds, the world's clock moved by an image. */
  const image = (backdrop = shown) =>
    frame(backdrop, { ...(over(clouds, (time += 1 / 60)) as object), lit: 1 })
  for (let tries = 0; tries < 40 && !capture.ready; tries++) await image()
  for (let at = 0; at < 120; at++) await image()
  assert.equal(capture.owed, true, 'the drift owes the view at rest at each image')
  assert.equal(capture.awaited(new Map()), false, 'the drift alone: no barrier image')
  const written = { ...shown, version: 2 }
  await image(written)
  const read: CubeBarrier = new Map()
  assert.equal(capture.awaited(read), true, 'the picture written awaited by the read')
  let images = 0
  for (; capture.awaited(read) && images <= TWO_CUBES; images++) await image(written)
  assert.ok(images <= TWO_CUBES, `ended within two cubes: ${images} images`)
  capture.dispose()
})

// A specified cubemap given no cube, its picture written twice: the second write lands once the
// cube begun after the first is under way. A page's read after it ends on a cube begun after the
// second. Before, a write made while the cubes of another were owed was taken for a film's frame
// and not counted: the read ended on the cube begun after the first write.
test('a picture written again while the cubes of a write are made is awaited whole by a page read', async () => {
  const { capture, shown, frame } = capturing({
    sourceType: 'specifiedCubemap',
    realTimeCapture: false,
    skyDistanceThreshold: 150000,
    sourceCubemapAngle: 0,
  })
  for (let tries = 0; tries < 40 && !capture.read(); tries++) await frame()
  for (let at = 0; at < 3; at++) await frame()
  const first = { ...shown, version: 2 }
  let layer = capture.read()!.layer
  await frame(first)
  // The cube under way at the first write swapped in: the one begun after it is under way.
  for (let at = 0; at < 60 && capture.read()!.layer === layer; at++) await frame(first)
  assert.notEqual(capture.read()!.layer, layer, 'the cube under way at the first write ready')
  assert.equal(capture.owed, true, 'the cube begun after it still owed')
  const second = { ...shown, version: 3 }
  await frame(second)
  layer = capture.read()!.layer
  const read: CubeBarrier = new Map()
  let swaps = 0,
    images = 0
  for (; capture.awaited(read) && images < 200; images++) {
    await frame(second)
    const now = capture.read()!.layer
    if (now !== layer) swaps++
    layer = now
  }
  assert.equal(swaps, 2, `until a cube begun after the second write is ready: ${images} images`)
  capture.dispose()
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
