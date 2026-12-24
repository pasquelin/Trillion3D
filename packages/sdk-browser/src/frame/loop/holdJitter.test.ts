// A still view whose culling verdicts wander under the antialiasing jitter — a field of ten thousand
// pebbles, each hidden on one phase and seen on the next — draws the same image every frame: it is
// held. What the verdicts decide, and what is summed from them, is no part of what holds it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { HOLD_SIGNATURE_VALUES, sampleWebgpuFrame } from './signature.ts'
import { unsettledReasons, unsettledMask } from './unsettled.ts'
import { settledRt } from './hold.fixture.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'

installGpuGlobals()

/** The frame signature of `rt` as it stands. */
function signature(rt: ReturnType<typeof settledRt>) {
  const into = new Float64Array(HOLD_SIGNATURE_VALUES)
  sampleWebgpuFrame(rt as Parameters<typeof sampleWebgpuFrame>[0], into)
  return Array.from(into)
}

test('what the culling verdicts decide leaves the frame signature as it was', () => {
  const rt = settledRt()
  const before = signature(rt)
  // One phase of the jitter later: other clusters hidden, other pages asked placement by placement.
  Object.assign(rt.run, {
    selectedTriangles: rt.run.selectedTriangles + 28_000,
    submittedTriangles: rt.run.submittedTriangles + 28_000,
    blendSubmittedTriangles: rt.run.blendSubmittedTriangles + 5,
    frustumRejected: rt.run.frustumRejected + 3,
    lodLevel: rt.run.lodLevel + 1,
    visible: rt.run.visible + 16,
    cutEpoch: rt.run.cutEpoch + 1,
  })
  assert.deepEqual(signature(rt), before, 'the same image: the same signature')
  // A page landing is another image.
  rt.run.pageArrayEpoch++
  assert.notDeepEqual(signature(rt), before)
})

test('a cut whose lists moved under the poses and camera in place keeps no view moving', () => {
  const rt = settledRt()
  Object.assign(rt.run, { cutHeld: false, cutPosesHeld: true })
  assert.deepEqual(unsettledReasons(unsettledMask(rt)), [], 'lists rewritten by the verdicts alone')
  rt.run.cutPosesHeld = false
  assert.deepEqual(
    unsettledReasons(unsettledMask(rt)),
    ['cutMoving'],
    'a cut read under other poses or another camera: the next readback may still ask pages',
  )
})

// Mutant: the post pass's draws counted in the signature (`gpuDrawCalls` alone), red: a still view whose image is cut in one pass once it
// rests (`../render/cutRest.ts`) draws the same image as the cut in two passes before it, and would never hold on it (#1598).
test('a cut in one pass and a cut in two draw one image: the occlusion passes leave the signature as it was', () => {
  const rt = settledRt()
  // Two passes: each slot drawn by the main pass and again by the post pass.
  Object.assign(rt.run, { gpuDrawCalls: 12, postDrawCalls: 5 })
  const twoPasses = signature(rt)
  // One pass: every slot drawn once, by the main pass.
  Object.assign(rt.run, { gpuDrawCalls: 7, postDrawCalls: 0 })
  assert.deepEqual(signature(rt), twoPasses)
  // A slot more drawn is another image.
  rt.run.gpuDrawCalls++
  assert.notDeepEqual(signature(rt), twoPasses)
})
