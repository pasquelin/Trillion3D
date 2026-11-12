// A cube of the sky light made whole with a light the bounce has not read begins the bounce's
// light again once (`skyEpoch`), in the image that shows it, every view drawn with it: the capture
// tells it (`landed`) for each source — a real-time cube owed, a cubemap's or a picture's of
// another key, a picture written again once its owed cubes are made, a captured scene — and the
// frame's one hearer moves the epoch (`captureOf`). The image's step begins nothing of its own,
// and a picture at rest tells nothing.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { airShapeKey } from '../../lighting/atmosphere/shape.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import type { SkyLightBackdrop } from '../../modules/sky/skyLight/captureInputs.ts'
import { airShapeOfRuntime } from './airState.ts'
import { encodeSkyCapture } from './encodeSkyLight.ts'
import { readyLight } from './skyFollow.fixture.ts'

/** The light of `readyLight`, captured in real time or taken from a specified cubemap, the frame's
 *  gate recording what it is asked: the causes of the views drawn again, `drawn`. */
function frameLight(realTime: boolean) {
  const { rt, state } = readyLight()
  const { device } = fakeDevice({ limits: { maxTextureDimension2D: 8192 } })
  const drawn: number[] = [],
    failures: unknown[] = []
  const asked = (cause: number) => void drawn.push(cause)
  Object.assign(rt.gpu, { device })
  Object.assign(rt.run, { gate: { breakView: asked, resourcesChanged: asked } })
  const diagnosticFailure = (_: string, error: unknown) => void failures.push(error)
  Object.assign(rt, { diag: { diagnosticFailure } })
  const { part } = state.source!
  if (!realTime) {
    const light = { ...part.light, realTimeCapture: false, sourceType: 'specifiedCubemap' as const }
    state.source = { ...state.source!, part: { ...part, light } }
  }
  return { rt, state, device, drawn, failures }
}

test('the image’s step begins no light of its own: a capture whose owed falls, real-time or cubemap, tells its own cube', () => {
  for (const realTime of [true, false]) {
    const { rt, state, device, drawn } = frameLight(realTime)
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
    // The light handed to the frame (`readyLight`, `setSkyLightSource`) began it once already: a
    // light that came. The step's own beginnings are counted.
    const before = rt.bounce.skyEpoch
    encodeSkyCapture(rt, device, {} as GPUCommandEncoder)
    assert.equal(rt.bounce.skyEpoch - before, 0, realTime ? 'real time' : 'cubemap')
    assert.deepEqual(drawn, [], 'no view drawn again by the step')
  }
})

test('a backdrop picture written again begins the bounce’s light once, as its owed cubes are whole; at rest, nothing', async () => {
  const { rt, state, device, drawn, failures } = frameLight(false)
  const view = device
    .createTexture({
      size: { width: 8, height: 4 },
      format: 'rgba16float',
      usage: GPUTextureUsage.TEXTURE_BINDING,
    })
    .createView()
  // The capture made by the frame, its hearer the frame's own.
  state.capture = state.shape = undefined
  const shown = (version: number): SkyLightBackdrop => ({ view, version, turn: [0, 1], scale: 1 })
  const frame = async (backdrop: SkyLightBackdrop) => {
    state.source = { ...state.source!, backdrop }
    encodeSkyCapture(rt, device, device.createCommandEncoder())
    await new Promise((done) => setImmediate(done))
  }
  const start = rt.bounce.skyEpoch
  for (let tries = 0; tries < 40 && rt.bounce.skyEpoch === start; tries++) await frame(shown(1))
  assert.equal(rt.bounce.skyEpoch - start, 1, 'the picture’s cube landed: one beginning')
  const landed = rt.bounce.skyEpoch
  for (let n = 0; n < 40; n++) await frame(shown(1))
  assert.equal(rt.bounce.skyEpoch, landed, 'nothing written: no beginning')
  assert.deepEqual(drawn, [CAUSE.skyCubeLanded], 'nor any view drawn again')
  await frame(shown(2))
  for (let n = 0; n < 100 && state.capture!.owed; n++) await frame(shown(2))
  assert.equal(state.capture!.owed, false, 'the cubes the write owed are whole')
  assert.equal(rt.bounce.skyEpoch - landed, 1, 'the write shown: begun again, exactly once')
  assert.deepEqual(drawn, [CAUSE.skyCubeLanded, CAUSE.skyCubeLanded], 'every view drawn with it')
  for (let n = 0; n < 40; n++) await frame(shown(2))
  assert.equal(rt.bounce.skyEpoch - landed, 1, 'then at rest: nothing more')
  assert.deepEqual(failures, [])
})
