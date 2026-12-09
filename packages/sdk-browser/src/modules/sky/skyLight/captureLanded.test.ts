// A cube given, captured or written again lands once it is whole, and one let go is told as
// well, however long after the light was set: what holds the light the rays read is told then, or
// it holds the sky of before for good. At rest nothing is told.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { DEFAULT_AIR_SHAPE } from '../../../lighting/atmosphere/shape.ts'
import { gatedDevice, holdApart } from '../../../lighting/deferred/gatedDevice.fixture.ts'
import { noteFirstImage, pipelinesCompiling } from '../../../lighting/deferred/compileLedger.ts'
import { landUntil } from '../../../lighting/deferred/swapIn.fixture.ts'
import { surfaceRewritePipeline } from '../../../lighting/deferred/surfaceOverride.ts'
import { createSkyLightCapture } from './capture.ts'
import { skyLightInput } from './skyLightInput.fixture.ts'
import type { SkyLightBackdrop } from './captureInputs.ts'

function capturing(sourceType: string, gpu = fakeDevice()) {
  const { device } = gpu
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
  const input = {
    ...base,
    width: 16,
    position: [0, 0, 0],
    part: {
      ...base.part,
      light: {
        ...base.part.light,
        sourceType,
        realTimeCapture: false,
        affectsWorld: true,
        mobility: 'movable',
        skyDistanceThreshold: 150000,
        sourceCubemapAngle: 0,
      },
      quality: { ...base.part.quality, skyLightCaptureSupersample: 1, skyLightCloudDivider: 2 },
    },
  } as typeof base
  return { gpu, device, capture, input, landings: () => landed }
}

test('a scene captured says it landed once its faces are in the cube, and at each capture after', async () => {
  const { capture, input, landings } = capturing('capturedScene')
  const host = { captureHdrViews: async () => {} }
  capture.sceneDue(input)
  assert.equal(landings(), 0, 'nothing is in the cube yet')
  await capture.captureScene(host as never, input)
  assert.equal(landings(), 1)
  await capture.captureScene(host as never, input)
  assert.equal(landings(), 2, 'a recapture is another light, the cube read all along')
  capture.dispose()
})

// The capture begun again for another side (`restart`) lets the scene's cube go with its targets:
// the light it gave is gone at that look, not when the recapture lands.
test('a captured scene begun again for another side tells the light it gave is gone, once', async () => {
  const { capture, input, landings } = capturing('capturedScene')
  capture.sceneDue(input)
  await capture.captureScene({ captureHdrViews: async () => {} } as never, input)
  assert.equal(landings(), 1)
  capture.sceneDue({ ...input, width: 32 })
  assert.equal(landings(), 2, 'its cube gone with its targets: told')
  capture.sceneDue({ ...input, width: 32 })
  assert.equal(landings(), 2, 'nothing in the cube, at rest: nothing more')
  capture.dispose()
})

// The start that found the capture slot free starts the scene in its own step (`skyLightSubmitted`'s
// `startDue`), and the drawing takes the slot at its call (`captureHdrViews`): an await between the
// two would leave the slot free for another capture started with it.
test('a scene capture asks its host to draw in the step that starts it, before any await', async () => {
  const { capture, input } = capturing('capturedScene')
  let asked = 0
  capture.sceneDue(input)
  const drawing = capture.captureScene({ captureHdrViews: async () => void asked++ }, input)
  assert.equal(asked, 1, 'asked in the step of the look that found the slot free')
  await drawing
  capture.dispose()
})

// The rewrite of the surfaces the scene's faces draw rough is one of the scene's programs
// (`createCubemapPipelines`): asked with its copy at the first look that wants them, started after
// the first image — no frame waits for it, nor does a capture take the slot to wait for it —, and the
// scene is due once both landed.
test('a captured scene is not due while the surface rewrite its faces draw with compiles; it is once that landed, no frame held meanwhile', async () => {
  const kit = gatedDevice()
  const release = holdApart(kit.device, 'Trillion3D surface rewrite')
  const { device, capture, input } = capturing('capturedScene', kit)
  await landUntil(kit.land, () => capture.ready)
  await kit.land()
  noteFirstImage(device)
  assert.equal(capture.sceneDue(input), false, 'its programs asked at this look: not due yet')
  assert.equal(surfaceRewritePipeline(device).pending, true, 'the rewrite asked with the copy')
  assert.equal(pipelinesCompiling(device), false, 'started after the first image: no frame waits')
  for (let tries = 0; tries < 5; tries++) await kit.land()
  assert.equal(capture.sceneDue(input), false, 'its copy landed, the rewrite not: not due')
  release()
  await landUntil(kit.land, () => capture.sceneDue(input))
  assert.equal(capture.sceneDue(input), true, 'due once the rewrite landed')
  capture.dispose()
})

test('a capture that fails says nothing landed', async () => {
  const { capture, input, landings } = capturing('capturedScene')
  const refused = {
    captureHdrViews: async () => {
      throw new Error('SURFACE_CAPTURE_BUSY')
    },
  }
  capture.sceneDue(input)
  await capture.captureScene(refused as never, input)
  assert.equal(landings(), 0)
  capture.dispose()
})

test('a captured scene is captured again for another backdrop picture alone, never as it turns, scales or plays', async () => {
  const { capture, input, landings } = capturing('capturedScene')
  let drawn = 0
  const host = { captureHdrViews: async () => void drawn++ }
  const picture = {} as GPUTextureView
  /** A frame whose backdrop shows `view` at `frame`: a new object, as each move makes one. */
  const at = (frame: number, view = picture) => ({
    ...input,
    backdrop: {
      view,
      version: frame,
      turn: [Math.sin(frame), Math.cos(frame)] as const,
      scale: 1 + frame,
    },
  })
  // A frame: the look, the capture where one is due, and a turn of the loop the programs compile in.
  const frame = async (seen: ReturnType<typeof at>) => {
    if (capture.sceneDue(seen)) await capture.captureScene(host as never, seen)
    await new Promise((done) => setImmediate(done))
  }
  for (let tries = 0; !drawn && tries < 20; tries++) await frame(at(0))
  assert.equal(drawn, 1, 'the first look captures, once its programs are compiled')
  for (let n = 1; n <= 40; n++) await frame(at(n))
  assert.equal(drawn, 1, 'its writes, turns and intensities capture nothing')
  assert.equal(landings(), 1, 'nor tell the rays a new light')
  await frame(at(41, {} as GPUTextureView))
  assert.equal(drawn, 2, 'another picture is captured')
  assert.equal(landings(), 2)
  capture.dispose()
})

test('a specified cubemap given no cube takes the backdrop’s picture: copied once, again for a write, landed for each as its cube is whole, for another turn, and as it is taken back; its copy alone compiled', async () => {
  const { gpu, device, capture, input, landings } = capturing('specifiedCubemap')
  const view = device
    .createTexture({
      size: { width: 8, height: 4 },
      format: 'rgba16float',
      usage: GPUTextureUsage.TEXTURE_BINDING,
    })
    .createView()
  const shown: SkyLightBackdrop = { view, version: 1, turn: [0, 1], scale: 2 }
  const copies = () => gpu.draws.filter((draw) => draw.fragment === 'copyPanoramaFaceMain').length
  const frame = async (backdrop?: SkyLightBackdrop) => {
    capture.encode(device.createCommandEncoder(), { ...input, backdrop })
    await new Promise((done) => setImmediate(done))
  }
  for (let tries = 0; !landings() && tries < 20; tries++) await frame(shown)
  assert.equal(landings(), 1, 'its cube made once its copy is compiled')
  assert.equal(copies(), 6)
  for (let n = 0; n < 3; n++) await frame(shown)
  assert.equal(copies(), 6, 'at rest: nothing')
  assert.equal(landings(), 1, 'at rest: nothing told')
  // Not sliced here: the write is made whole in its frame.
  await frame({ ...shown, version: 2 })
  assert.equal(copies(), 12, 'a write: copied again')
  assert.equal(landings(), 2, 'another light the rays have not read: told once its cube is whole')
  await frame({ ...shown, version: 2 })
  assert.equal(landings(), 2, 'the same write: nothing more')
  await frame({ ...shown, version: 2, turn: [1, 0] })
  assert.equal(landings(), 3, 'a turn is another light')
  await frame()
  assert.equal(landings(), 4, 'taken back: the light it gave is gone')
  await frame()
  assert.equal(landings(), 4, 'no light, at rest: nothing told')
  const labels = gpu.renderPipelines.map((pipeline) => pipeline.label)
  assert.ok(!labels.includes('Trillion3D sky light cubemap copy'), 'no cube copy compiled')
  assert.ok(!labels.includes('Trillion3D sky light scene copy'), 'no scene copy compiled')
  capture.dispose()
})

// The capture begun again for another side (`restart`) lets the cube the light read go with its
// targets: taken back in that image, the picture leaves no cube to make again, and the light it
// gave is gone all the same.
test('a picture taken back in the image its cube is begun again for another side tells the light it gave is gone, once', async () => {
  const { device, capture, input, landings } = capturing('specifiedCubemap')
  const view = device
    .createTexture({
      size: { width: 8, height: 4 },
      format: 'rgba16float',
      usage: GPUTextureUsage.TEXTURE_BINDING,
    })
    .createView()
  const backdrop: SkyLightBackdrop = { view, version: 1, turn: [0, 1], scale: 1 }
  const frame = async (seen: typeof input) => {
    capture.encode(device.createCommandEncoder(), seen)
    await new Promise((done) => setImmediate(done))
  }
  for (let tries = 0; !landings() && tries < 20; tries++) await frame({ ...input, backdrop })
  assert.equal(landings(), 1, 'its cube made once its copy is compiled')
  await frame({ ...input, width: 32 })
  assert.equal(landings(), 2, 'taken back as its side changed: told')
  await frame({ ...input, width: 32 })
  assert.equal(landings(), 2, 'no light, at rest: nothing more')
  capture.dispose()
})
