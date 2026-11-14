// The frame's interval explained on the display's refreshes (`frameTime.ts`): the boss's HUD read
// `45 i/s 24.56 ms · CPU 2.45 · GPU 16.93` on a 120 Hz display, and nobody could say why the CPU and
// the GPU do not add up to the frame.
import test from 'node:test'
import assert from 'node:assert/strict'
import { explainFrame } from './frameTime.ts'

/** A 120 Hz display's refresh, ms. */
const REFRESH = 1000 / 120

test("the boss's image: a GPU of 16.93 ms takes 3 refreshes, and 0.26 ms less lands it in 2", () => {
  const image = explainFrame({
    intervalMs: 24.56,
    refreshMs: REFRESH,
    cpuMs: 2.45,
    gpuMs: 16.93,
    held: false,
  })
  assert.equal(image.refreshes, 3)
  assert.equal(image.bound, 'gpu')
  assert.ok(Math.abs(image.waitMs! - 7.63) < 1e-9, 'the interval less the GPU, never less both')
  assert.ok(Math.abs(image.toNextRefreshMs! - (16.93 - 2 * REFRESH)) < 1e-9)
  assert.equal(image.toNextRefreshMs!.toFixed(2), '0.26')
})

test('a processor inside the refreshes before the last does not hold the frame, and an image alone names nothing else', () => {
  // 3 refreshes for 6 ms of GPU and 3 of CPU: what held it is neither clock's work, and an image
  // carries no count of what left its refreshes out — never the display's cadence by default.
  const paced = explainFrame({
    intervalMs: 3 * REFRESH,
    refreshMs: REFRESH,
    cpuMs: 3,
    gpuMs: 6,
    held: false,
  })
  assert.equal(paced.bound, null)
  assert.equal(paced.toNextRefreshMs, null)
  const unknown = explainFrame({
    intervalMs: 3 * REFRESH,
    refreshMs: REFRESH,
    cpuMs: 3,
    gpuMs: null,
    held: false,
  })
  assert.equal(unknown.bound, null, 'an untimed GPU might hold it: unsaid')
})

test('the CPU holds an image it is busier than the refreshes before the last for', () => {
  const image = explainFrame({
    intervalMs: 2 * REFRESH,
    refreshMs: REFRESH,
    cpuMs: 10,
    gpuMs: 4,
    held: false,
  })
  assert.equal(image.bound, 'cpu')
  assert.ok(Math.abs(image.toNextRefreshMs! - (10 - REFRESH)) < 1e-9)
})

test('a held frame is bound by nothing, and one refresh by the display', () => {
  const held = explainFrame({
    intervalMs: REFRESH,
    refreshMs: REFRESH,
    cpuMs: 0.4,
    gpuMs: null,
    held: true,
  })
  assert.deepEqual(held, { refreshes: 1, bound: null, waitMs: null, toNextRefreshMs: null })
  const fast = explainFrame({
    intervalMs: REFRESH,
    refreshMs: REFRESH,
    cpuMs: 2,
    gpuMs: 5,
    held: false,
  })
  assert.equal(fast.bound, 'display', "an image every refresh: the display's own rate")
  assert.equal(fast.toNextRefreshMs, null, 'no refresh to save under one')
})

// "Limited by" compared the image's GPU time alone with the refreshes: 31.5 ms of image beside
// 6.9 ms a frame of work outside the images read "frame pace" at 24 a second, the device full.
test('the GPU holds a frame with the work it ran beside the image: 31.5 ms and 6.9 outside the images pass four refreshes', () => {
  const times = {
    intervalMs: 5 * REFRESH,
    refreshMs: REFRESH,
    cpuMs: 4.3,
    gpuMs: 31.5,
    held: false,
  }
  assert.equal(explainFrame(times).bound, null, 'the image alone passes no four refreshes')
  const image = explainFrame({ ...times, besideMs: 6.9 })
  assert.equal(image.bound, 'gpu')
  assert.ok(Math.abs(image.toNextRefreshMs! - (38.4 - 4 * REFRESH)) < 1e-9)
  assert.ok(Math.abs(image.waitMs! - (5 * REFRESH - 31.5)) < 1e-9, "the wait: the image's GPU's")
})
