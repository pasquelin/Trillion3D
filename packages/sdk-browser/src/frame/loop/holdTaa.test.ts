// A view whose temporal pass runs is drawn until its history is whole, then held on its converged
// image like any still view; a change draws again on the history it holds. A view that does not
// accumulate holds as before.
import test from 'node:test'
import assert from 'node:assert/strict'
import { holdWebgpuFrame } from './hold.ts'
import { createTaaFrameState, stochasticPhase } from '../../post/taa/frameState.ts'
import { taaConverged } from '../../post/taa/landing.ts'
import { historySampleLaws } from '../../post/taa/historyWgsl.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { noiseFrame } from '../render/noiseFrame.ts'
import { lightingPhase } from '../../lighting/surfaceAtlas/lighting/phase.ts'
import { armHold, drawFinalImage, temporalRt } from './hold.fixture.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'

installGpuGlobals()

/** `frame` as `count` images drawn at the display's size leave it: the jitter `count` phases on. */
function accumulate(frame: ReturnType<typeof createTaaFrameState>, count: number) {
  frame.hasHistory = count > 0
  frame.accumulated = count
  frame.sample = count % frame.phases
}

test('a quiet view whose history is not whole is drawn every frame, its jitter running on', () => {
  const { rt } = temporalRt()
  const { device } = fakeDevice()
  for (let i = 0; i < 3; i++) assert.equal(holdWebgpuFrame(rt, device), false)
  assert.equal(rt.run.frameHeld, false)
})

test('the history is whole after whole cycles holding its most samples at every display pixel', () => {
  const frame = createTaaFrameState()
  const { samples } = historySampleLaws(1)
  // At the display's size every image reaches every pixel: ⌈16 / 11⌉ = 2 cycles of 11 phases.
  const whole = frame.phases * Math.ceil(samples / frame.phases)
  assert.equal(whole, 22)
  accumulate(frame, whole - 1)
  assert.equal(taaConverged(frame, 64, 64), false, 'a phase short')
  accumulate(frame, whole)
  assert.equal(taaConverged(frame, 64, 64), true)
  accumulate(frame, whole + 1)
  assert.equal(taaConverged(frame, 64, 64), false, 'held only at the end of a cycle')
  // At half the display per axis a cycle reaches a pixel a quarter as often: 37 phases, ⌈16 /
  // 9.25⌉ = 2 cycles.
  frame.phases = 37
  accumulate(frame, 74)
  assert.equal(taaConverged(frame, 32, 64), true)
  accumulate(frame, 37)
  assert.equal(taaConverged(frame, 32, 64), false)
})

test('a quiet view whose history is whole is held on the image it last drew, until a change', () => {
  const { rt, frame } = temporalRt()
  const { device } = fakeDevice()
  accumulate(frame, 22)
  drawFinalImage(rt, device)
  const drawn = rt.run.imageRevision
  assert.equal(holdWebgpuFrame(rt, device), true, 'held: nothing encoded, the image redisplayed')
  assert.equal(rt.run.frameHeld, true)
  assert.equal(frame.accumulated, 22, 'a held frame accumulates nothing')
  assert.equal(rt.run.imageRevision, drawn, 'no present without a drawn image to show')
  // A change breaks the hold: drawn again, on the history it holds — a view cut alone drops it.
  rt.run.gate.resourcesChanged(CAUSE.pageLanded)
  assert.equal(holdWebgpuFrame(rt, device), false)
  assert.equal(frame.hasHistory, true)
})

// The analysis drawn on the step its targets hold while the programs of the one asked compile
// (`drawnWork`): a whole history is no rest, the view draws on until it swaps — no compile that lands
// wakes a held view.
test('a quiet view whose analysis waits to swap to the step asked draws on, its history whole', () => {
  const { rt, frame } = temporalRt()
  const { device } = fakeDevice()
  accumulate(frame, 22)
  drawFinalImage(rt, device)
  frame.swapPending = true
  for (let i = 0; i < 3; i++) assert.equal(holdWebgpuFrame(rt, device), false)
  frame.swapPending = false
  drawFinalImage(rt, device)
  assert.equal(holdWebgpuFrame(rt, device), true, 'swapped, its history whole: held')
})

test('a view that does not accumulate holds its quiet frame', () => {
  const { rt } = temporalRt()
  const { device } = fakeDevice()
  rt.run.diagnostic = 'xray'
  drawFinalImage(rt, device)
  assert.equal(holdWebgpuFrame(rt, device), true)
})

test('a session opened to measure draws its converged temporal view every frame', () => {
  const { rt, frame } = temporalRt()
  const { device } = fakeDevice()
  accumulate(frame, 22)
  Object.assign(rt.context, { drawConverged: true })
  for (let i = 0; i < 3; i++) assert.equal(holdWebgpuFrame(rt, device), false)
  assert.equal(rt.run.frameHeld, false, 'each frame costs a draw')
})

test('a view without accumulation turns the lighting noise on each image drawn, never on a held one', () => {
  const { rt, frame } = temporalRt()
  const { device } = fakeDevice()
  rt.gpu.temporalLevel = 'off'
  armHold(rt)
  // No temporal pass, no cycle of the noise to go through: the establishment ends on one final image, which turns the noise like any image drawn and meets the canonical phase.
  const phaseZero = (final: boolean) =>
    final && assert.equal(lightingPhase(rt), 0, 'the final image: phase zero')
  assert.equal(drawFinalImage(rt, device, phaseZero), 1)
  assert.equal(holdWebgpuFrame(rt, device), true)
  assert.equal(
    stochasticPhase(frame),
    1,
    'held: no image drawn after the final one, the noise as it was',
  )
  for (let image = 1; image <= 3; image++) {
    rt.run.gate.resourcesChanged(CAUSE.pageLanded)
    assert.equal(holdWebgpuFrame(rt, device), false)
    assert.equal(stochasticPhase(frame), 2 * image, 'drawn: the next phase')
    assert.equal(lightingPhase(rt), noiseFrame(rt), 'one clock: the lighting reads the noise’s')
    assert.equal(
      lightingPhase(rt),
      0,
      'an isolated change counts from itself: no temporal pass, no cycle of the noise to keep unbroken',
    )
    armHold(rt)
    assert.equal(drawFinalImage(rt, device, phaseZero), 1)
    assert.equal(holdWebgpuFrame(rt, device), true)
    assert.equal(
      stochasticPhase(frame),
      2 * image + 1,
      'held again: the phase of the final image shown',
    )
  }
})
