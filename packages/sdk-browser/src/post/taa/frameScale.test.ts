import test from 'node:test'
import assert from 'node:assert/strict'
import { DISPLAY, enter, runtime } from './frameScale.fixture.ts'
import { scaleControl } from './frame.fixture.ts'
import { TAA_SAMPLES, upscalePhases } from './jitter.ts'
import { createViewScale } from '../../frame/view/viewScale.ts'
import { aheadTaaImage } from './frame.ts'

// Every image of a view is drawn at the controller's scale, the budget's, its camera moving or still
// — as the reference's, the scale never follows the camera, so stopping it changes nothing —, and
// the targets stay made at the bounds' maximum.
test('a moving, a convergence, a quiet and a still image all draw at the controller', () => {
  const { rt, moving } = runtime()
  assert.ok(moving < 1)
  enter(rt, false)
  assert.equal(scaleControl(rt).drawn, moving)
  assert.ok(rt.gpu.targetSize[0] < DISPLAY[0], 'drawn below the display')
  // The pass upsamples that render to the display itself: its jitter cycle follows the ratio, in
  // the render's own pixels.
  const { frame } = rt.gpu.temporal!
  assert.equal(frame.phases, upscalePhases(rt.gpu.targetSize[0], DISPLAY[0]))
  assert.ok(frame.phases > TAA_SAMPLES)
  assert.deepEqual([...frame.jitterGrid], rt.gpu.targetSize)
  assert.equal(scaleControl(rt).steered, true, 'the moving image is what the controller measures')
  rt.run.textureConverging = true
  enter(rt, true)
  assert.equal(scaleControl(rt).drawn, moving, 'the convergence is drawn at the controller too')
  assert.equal(scaleControl(rt).steered, false, 'a convergence image is not measured')
  rt.run.textureConverging = false
  enter(rt, true)
  assert.equal(scaleControl(rt).drawn, moving, 'the quiet image is drawn at the controller too')
  assert.equal(scaleControl(rt).steered, true, 'and measured')
  assert.equal(scaleControl(rt).allocated(), 1, "in targets made at the bounds' maximum")
  // Still for many images: still at the controller's scale, measured, the size sized ahead alike.
  for (let image = 0; image < 4; image++) enter(rt, true)
  assert.deepEqual([scaleControl(rt).drawn, scaleControl(rt).steered], [moving, true], 'still')
  const ahead = [0, 0]
  aheadTaaImage(rt, ahead, new Float64Array(2))
  assert.deepEqual(ahead, rt.gpu.targetSize, 'the marked depth sizes it as the image is drawn')
  // A capture drawn aside whose view has the pass off (the last image of fewer than four, drawn
  // without temporal antialiasing): no accumulation, no scale.
  rt.capture.capturing = true
  rt.gpu.temporalLevel = 'off'
  enter(rt, false)
  assert.deepEqual(
    [scaleControl(rt).drawn, rt.gpu.targetSize],
    [1, DISPLAY],
    'no accumulation, no scale',
  )
})

test("a capture that accumulates draws at its own view's scale, the display's (the screenshot run-up of the reference)", () => {
  const { rt } = runtime()
  rt.views.active = { scale: createViewScale(1, { wanted: () => 1 }) } as never
  rt.capture.capturing = true
  enter(rt, false)
  assert.equal(rt.views.active.scale.drawn, 1)
  assert.deepEqual(rt.gpu.targetSize, DISPLAY)
  assert.ok(rt.gpu.temporal!.frame.phases >= 1, 'and accumulates')
})
