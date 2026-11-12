// A real-time cube the sky light's capture owed, made whole, is shown: the view drawn again and the
// bounce beginning its light again (`skyEpoch`, `encodeSkyCapture`). A light of another source — a
// cubemap, its backdrop's picture, a captured scene — tells its own cube as it lands (`landed`): an
// image drawn once more because a program of its capture landed shows no new cube, and begins no
// light again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { airShapeKey } from '../../lighting/atmosphere/shape.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { airShapeOfRuntime } from './airState.ts'
import { encodeSkyCapture } from './encodeSkyLight.ts'
import { readyLight } from './skyFollow.fixture.ts'

/** The light of `readyLight` captured in real time, or taken from a specified cubemap, its
 *  capture owing the view one image (a program that landed) which the image's step pays. */
function owedOnce(realTime: boolean) {
  const { rt, state } = readyLight()
  const { device } = fakeDevice({ limits: { maxTextureDimension2D: 8192 } })
  const broken: number[] = []
  Object.assign(rt.gpu, { device })
  Object.assign(rt.run, { gate: { breakView: (cause: number) => broken.push(cause) } })
  const { part } = state.source!
  if (!realTime) {
    const light = { ...part.light, realTimeCapture: false, sourceType: 'specifiedCubemap' as const }
    state.source = { ...state.source!, part: { ...part, light } }
  }
  const reads = [true, false]
  const read = state.capture!.read()
  state.capture = {
    ready: true,
    get owed() {
      return reads.shift() ?? false
    },
    encode() {},
    read: () => read,
    prepareBackdrop() {},
  } as never
  state.shape = airShapeKey(airShapeOfRuntime(rt))
  return { rt, device, broken }
}

test('a real-time cube made whole is shown and begins the bounce’s light again; an image drawn for a cubemap’s program landing begins nothing', () => {
  for (const realTime of [true, false]) {
    const { rt, device, broken } = owedOnce(realTime)
    // The light handed to the frame (`readyLight`, `setSkyLightSource`) began it once already: a
    // light that came. The step's own beginnings are counted.
    const before = rt.bounce.skyEpoch
    encodeSkyCapture(rt, device, {} as GPUCommandEncoder)
    const begun = rt.bounce.skyEpoch - before
    assert.equal(begun, realTime ? 1 : 0, realTime ? 'begun again' : 'no new light')
    assert.deepEqual(broken, realTime ? [CAUSE.skyCaptureShown] : [], 'the view drawn again')
  }
})
