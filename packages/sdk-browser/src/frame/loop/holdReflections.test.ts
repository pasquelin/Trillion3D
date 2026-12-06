// The reflections' history follows a change by blending, at the setting's images until it has stood settled the images that
// forget the change (`ReflectionView.forgetImages`): a view held four images after its camera stopped froze what the motion left in
// it. A view whose last image traced them with their history on is drawn till those images have passed since its last change;
// one whose last image traced none, or traced them with no history, owes nothing.
import test from 'node:test'
import assert from 'node:assert/strict'
import { unsettledMask, unsettledReasons } from './unsettled.ts'
import { settledRt } from './hold.fixture.ts'
import { imagesToForget } from '../../lighting/bounce/screen/historyReady.ts'
import { defaultReflections } from '../../../../sdk-core/src/contracts/reflectionResolve.ts'

/** A settled runtime whose view keeps its lit image (`keepsLitImage`), one held already, its last image staged as the reflections'
 *  seventh and traced (the rank of the trace's depth that image's) under `settings`; its view last changed at image 261. */
function tracedRt(settings = defaultReflections()) {
  const rt = settledRt()
  const frame = { image: 7, settings }
  rt.gpu.reflection = { lit: { held: { valid: true } }, frame, depthImage: 7 } as never
  Object.assign(rt.vis, { gpuHiz: {} })
  Object.assign(rt.gpu, { hdrTexture: {}, deferred: {} })
  rt.run.frame = rt.run.images = rt.run.viewFrames = rt.run.viewImages = 261
  rt.run.gate.hold.noise.changedAt = 261
  return { rt, frame }
}

test('reflections traced with their history keep a changed view drawn till the images their setting forgets a change in', () => {
  const { rt } = tracedRt()
  const forget = imagesToForget(defaultReflections().historyFrames)
  rt.run.frame = rt.run.images = rt.run.viewFrames = rt.run.viewImages = 265
  assert.deepEqual(
    unsettledReasons(unsettledMask(rt)),
    ['reflections'],
    'four images after the camera stopped',
  )
  rt.run.frame = rt.run.images = rt.run.viewFrames = rt.run.viewImages = 261 + forget - 1
  assert.deepEqual(
    unsettledReasons(unsettledMask(rt)),
    ['reflections'],
    'the last image before what the motion left is under a display step',
  )
  rt.run.frame = rt.run.images = rt.run.viewFrames = rt.run.viewImages = 261 + forget
  assert.equal(unsettledMask(rt), 0, 'the history has forgotten the change')
})

test('the images waited for are the history’s own setting’s', () => {
  const settings = { ...defaultReflections(), historyFrames: 24 }
  const { rt } = tracedRt(settings)
  rt.run.frame = rt.run.images = rt.run.viewFrames = rt.run.viewImages = 261 + imagesToForget(12)
  assert.deepEqual(
    unsettledReasons(unsettledMask(rt)),
    ['reflections'],
    'a history of 24 images forgets slower than one of 12',
  )
  rt.run.frame = rt.run.images = rt.run.viewFrames = rt.run.viewImages = 261 + imagesToForget(24)
  assert.equal(unsettledMask(rt), 0)
})

test('reflections owe nothing where the last image traced none, traced them with no history, or the view keeps no lit image', () => {
  const { rt, frame } = tracedRt()
  rt.run.frame = rt.run.images = rt.run.viewFrames = rt.run.viewImages = 265
  assert.deepEqual(unsettledReasons(unsettledMask(rt)), ['reflections'])
  frame.image = 8
  assert.equal(unsettledMask(rt), 0, 'the last image staged them and traced none')
  frame.image = 7
  frame.settings = { ...frame.settings, temporal: false }
  assert.equal(unsettledMask(rt), 0, 'a history that is off')
  frame.settings = { ...frame.settings, temporal: true }
  rt.views.active = {
    ...rt.views.active,
    overrides: { ...rt.views.active.overrides, reflections: false },
  }
  assert.equal(unsettledMask(rt), 0, 'a view that reflects nothing')
})
