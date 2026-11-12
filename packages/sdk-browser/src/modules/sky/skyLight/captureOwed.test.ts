// What the real-time capture reads moved (a face of the sky meshes that shows a sky that moved): the
// main view draws on until a cube begun after the move is the ready one, which a still world's hold
// would otherwise cut short.
import test from 'node:test'
import assert from 'node:assert/strict'
import { advanceCapture, newCaptureState, oweCubes, restartCube } from './schedule.ts'
import { skyCaptureOwed } from '../../../frame/render/skyLightState.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'

const SLICED = { timeSlice: true, facesPerFrame: 2, mips: 8 }

/** A sliced capture past its first whole frames, at the start of a cube. */
function sliced() {
  const state = newCaptureState()
  for (let frame = 0; frame < 2; frame++) advanceCapture(state, SLICED)
  return state
}

test('a sliced capture owes the cube under way and the next: no less than a whole cube of frames', () => {
  const state = sliced()
  // A few steps into a cube: it holds faces drawn before the move.
  for (let frame = 0; frame < 5; frame++) advanceCapture(state, SLICED)
  const ready = state.ready
  oweCubes(state)
  assert.equal(state.owed, 2)
  let frames = 0
  while (state.owed > 0 && frames < 100) {
    advanceCapture(state, SLICED)
    frames++
  }
  assert.ok(frames > 16, `the next cube is whole too: ${frames} frames`)
  assert.equal(state.ready, ready, 'two cubes on, swapped twice')
  assert.equal(state.owed, 0)
})

test('a program landing begins the cube under way again: one cube of frames, swapped once', () => {
  const state = sliced()
  // A few steps into a cube: its faces drawn without the program that landed.
  for (let frame = 0; frame < 5; frame++) advanceCapture(state, SLICED)
  const ready = state.ready
  restartCube(state)
  assert.equal(state.owed, 1)
  let frames = 0
  while (state.owed > 0 && frames < 100) {
    advanceCapture(state, SLICED)
    frames++
  }
  assert.equal(frames, 17, 'its 16 slices from the next frame, swapped in at the one after')
  assert.notEqual(state.ready, ready, 'one cube on, swapped once')
})

test('a capture drawn whole in a frame owes nothing past that frame', () => {
  const state = newCaptureState()
  advanceCapture(state, { ...SLICED, timeSlice: false })
  oweCubes(state)
  advanceCapture(state, { ...SLICED, timeSlice: false })
  assert.equal(state.owed, 0)
})

test('a capture owed draws on the view that makes it alone: a face drawn for it would owe it again', () => {
  const main = {},
    face = {},
    views = { main, active: main },
    capture = { capturing: false },
    owed = { owed: true }
  const rt = { views, capture, skyLight: { capture: owed } } as unknown as WebgpuPagesRuntime
  assert.equal(skyCaptureOwed(rt), true)
  views.active = face
  assert.equal(skyCaptureOwed(rt), false, 'a view beside it')
  views.active = main
  capture.capturing = true
  assert.equal(skyCaptureOwed(rt), false, 'a capture of the image aside')
  capture.capturing = false
  owed.owed = false
  assert.equal(skyCaptureOwed(rt), false)
})
