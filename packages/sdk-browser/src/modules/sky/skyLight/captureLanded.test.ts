// A cube given or captured lands when it is made, however long after the light was set: what holds the light
// the rays read is told then, or it holds the sky of before for good.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { DEFAULT_AIR_SHAPE } from '../../../lighting/atmosphere/shape.ts'
import { createSkyLightCapture } from './capture.ts'
import { skyLightInput } from './skyLightInput.fixture.ts'

function capturing(sourceType: string) {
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
  return { device, capture, input, landings: () => landed }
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
