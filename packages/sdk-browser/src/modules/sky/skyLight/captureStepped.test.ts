// The capture owes the view that makes it frames only while they step it: a frame its programs do not let
// step (compiling, or refused and waiting to be asked again) owes none, or a refused one would keep the
// view drawn for a cube that never comes.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { DEFAULT_AIR_SHAPE } from '../../../lighting/atmosphere/shape.ts'
import { createSkyLightCapture } from './capture.ts'
import { skyLightInput } from './skyLightInput.fixture.ts'

test('a capture its programs do not let step owes no frame', () => {
  const { device } = fakeDevice()
  const capture = createSkyLightCapture(
    device,
    () => {},
    DEFAULT_AIR_SHAPE,
    () => {},
  )
  const base = skyLightInput(device, {})
  const input = {
    ...base,
    width: 16,
    part: {
      ...base.part,
      light: { ...base.part.light, realTimeCapture: true },
      quality: { ...base.part.quality, skyLightCloudDivider: 2 },
    },
  } as typeof base
  // Its first frame makes its targets, which starts it afresh: owed after it, if anything.
  capture.encode(device.createCommandEncoder(), input)
  capture.owe()
  assert.equal(capture.owed, false, 'its programs only asked: the frame did not step it')
  capture.dispose()
})
