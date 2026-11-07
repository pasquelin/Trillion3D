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
