// The sky light of a backdrop: its first cube made whole in a frame and told (`landed`), the light the
// rays read restarted; the same picture moving — a write, a turn — made over the frames into the other
// filtered cube on the real-time capture's slices, read once whole, told nothing, so the global
// illumination keeps converging; its intensity carried by the light's colour from the frame it moves
// in, no cube made; another picture made whole and told again; nothing at rest.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { gateCompiles } from '../../../lighting/deferred/gatedDevice.fixture.ts'
import { DEFAULT_AIR_SHAPE } from '../../../lighting/atmosphere/shape.ts'
import { createSkyLightCapture } from './capture.ts'
import { TIME_SLICE_COUNT } from './layout.ts'
import { skyLightInput } from './skyLightInput.fixture.ts'
import type { SkyLightBackdrop } from './captureInputs.ts'

/** A capture of a backdrop on the fake device, the passes each frame encodes counted. */
function backdropLight(timeSlice = true) {
  const { device } = fakeDevice()
  let landed = 0
  const capture = createSkyLightCapture(
    device,
    (error) => {
      throw error
    },
    DEFAULT_AIR_SHAPE,
    () => landed++,
  )
  const base = skyLightInput(device, {})
  const picture = () =>
    device
      .createTexture({
        size: [8, 4],
        format: 'rgba16float',
        usage: GPUTextureUsage.TEXTURE_BINDING,
      })
      .createView()
  let backdrop: SkyLightBackdrop = { view: picture(), version: 1, turn: [0, 1], scale: 1 }
  const quality = {
    ...base.part.quality,
    skyLightTimeSlicing: timeSlice,
    skyLightFacesPerFrame: 2,
    skyLightCloudDivider: 2,
  }
  const input = () =>
    ({
      ...base,
      width: 16,
      position: [0, 0, 0],
      backdrop,
      part: {
        ...base.part,
        backdrop: true,
        light: { ...base.part.light, realTimeCapture: false, sourceType: 'specifiedCubemap' },
        quality,
      },
    }) as typeof base
  /** One frame: the passes it encoded. */
  const frame = () => {
    let passes = 0
    const encoder = device.createCommandEncoder()
    const render = encoder.beginRenderPass.bind(encoder),
      compute = encoder.beginComputePass.bind(encoder)
    encoder.beginRenderPass = (descriptor) => (passes++, render(descriptor))
    encoder.beginComputePass = (descriptor) => (passes++, compute(descriptor))
    capture.encode(encoder, input())
    return passes
  }
  const move = (to: Partial<SkyLightBackdrop>) => (backdrop = { ...backdrop, ...to })
  // A real-time capture's slices, but for its clouds' faces: the six faces two a frame, then each
  // step after the clouds' a frame.
  const frames = Math.ceil(6 / 2) + TIME_SLICE_COUNT - 2
  return { capture, frame, move, picture, landings: () => landed, frames }
}

/** Frames until the light's cube shows the backdrop as it is, at most `most`. */
function untilShown(light: ReturnType<typeof backdropLight>, most = 64) {
  let frames = 0
  do {
    light.frame()
    frames++
  } while (light.capture.backdropOwed && frames < most)
  return frames
}

test('a backdrop’s first cube is made whole and told; nothing is drawn at rest', async () => {
  const light = backdropLight()
  assert.equal(light.capture.backdropOwed, false, 'no backdrop handed yet: nothing owed')
  light.frame()
  assert.equal(light.capture.backdropOwed, true, 'owed while its copy compiles, no cube made')
  for (let frame = 0; frame < 8 && !light.capture.read(); frame++) {
    light.frame()
    await new Promise((resolve) => setImmediate(resolve))
  }
  assert.equal(light.landings(), 1, 'the light the rays read starts again once')
  assert.equal(light.capture.read()?.layer, 0)
  assert.equal(light.capture.backdropOwed, false)
  for (let frame = 0; frame < 20; frame++) assert.equal(light.frame(), 0, 'at rest: nothing')
  light.capture.dispose()
})

test('a backdrop that moves is made over the frames into the other cube, the rays told nothing', async () => {
  const light = backdropLight()
  for (let frame = 0; frame < 8 && !light.capture.read(); frame++) {
    light.frame()
    await new Promise((resolve) => setImmediate(resolve))
  }
  for (const to of [{ version: 2 }, { turn: [1, 0] as const }]) {
    const layer = light.capture.read()!.layer
    light.move(to)
    const frames = untilShown(light)
    assert.equal(frames, light.frames, `${JSON.stringify(to)}: a cube in a sliced capture's frames`)
    assert.notEqual(light.capture.read()!.layer, layer, 'read from the other cube, once whole')
  }
  assert.equal(light.landings(), 1, 'a move restarts nothing the rays read')
  // A move under way while it moves again: the cube after it shows the last.
  light.move({ version: 3 })
  light.frame()
  light.move({ version: 4 })
  assert.equal(untilShown(light), 2 * light.frames - 1)
  assert.equal(light.frame(), 0, 'then at rest')
  // A move taken back while its cube is under way: owed until that cube is in, then the next.
  light.move({ version: 5 })
  light.frame()
  light.move({ version: 4 })
  assert.equal(light.capture.backdropOwed, true, 'a cube under way is owed')
  assert.equal(untilShown(light), 2 * light.frames - 1)
  // Another picture: made whole in its frame, and told.
  light.move({ view: light.picture() })
  assert.equal(untilShown(light), 1)
  assert.equal(light.landings(), 2)
  light.capture.dispose()
})

test('a backdrop’s intensity makes no cube: the light’s colour carries it (`skyLightColorScale`)', async () => {
  const light = backdropLight()
  for (let frame = 0; frame < 8 && !light.capture.read(); frame++) {
    light.frame()
    await new Promise((resolve) => setImmediate(resolve))
  }
  for (const scale of [3, 0.25, 7]) {
    light.move({ scale })
    assert.equal(light.frame(), 0, `intensity ${scale}: nothing drawn`)
    assert.equal(light.capture.backdropOwed, false, 'no quiet view is owed')
  }
  assert.equal(light.landings(), 1)
  light.capture.dispose()
})

test('a light not time sliced makes a moved backdrop’s cube whole in a frame, told nothing', async () => {
  const light = backdropLight(false)
  for (let frame = 0; frame < 8 && !light.capture.read(); frame++) {
    light.frame()
    await new Promise((resolve) => setImmediate(resolve))
  }
  light.move({ turn: [1, 0] })
  assert.equal(untilShown(light), 1)
  assert.equal(light.landings(), 1)
  light.capture.dispose()
})

test('the copy of a backdrop is asked before any picture is handed', () => {
  const { device } = fakeDevice()
  const { compiled } = gateCompiles(device)
  const capture = createSkyLightCapture(
    device,
    () => {},
    DEFAULT_AIR_SHAPE,
    () => {},
  )
  const asked = compiled.async
  capture.prepareBackdrop()
  assert.ok(compiled.async > asked, 'compiled while the picture goes up')
  const again = compiled.async
  capture.prepareBackdrop()
  assert.equal(compiled.async, again, 'asked once')
  capture.dispose()
})
