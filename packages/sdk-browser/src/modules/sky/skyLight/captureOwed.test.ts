// What the real-time capture reads moved (a face of the sky meshes that shows a sky that moved): the
// main view draws on until a cube begun after the move is the ready one, which a still world's hold
// would otherwise cut short. A barrier draws for the cubes of one debt at most: a debt its own images
// renew (the clouds' drift under the real clock) would draw it images for ever.
import test from 'node:test'
import assert from 'node:assert/strict'
import { advanceCapture, newCaptureState, oweCubes, restartCube } from './schedule.ts'
import { skyCaptureOwed, skyCubeAwaited } from '../../../frame/render/skyLightState.ts'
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

test('a debt the images renew — a look that moves at each, the clouds drifting — is awaited by a barrier for the cubes of one debt at most', () => {
  const state = sliced()
  for (let frame = 0; frame < 5; frame++) advanceCapture(state, SLICED)
  oweCubes(state)
  assert.equal(state.awaited, 2, 'a debt made while none is owed: its two cubes awaited')
  let frames = 0
  while (state.awaited > 0 && frames < 100) {
    // Owed again before each step, as the look of a drifting sky tells it (`encodeCapture`).
    oweCubes(state)
    advanceCapture(state, SLICED)
    frames++
  }
  assert.equal(state.awaited, 0, `the cubes a barrier draws for made whole: ${frames} frames`)
  assert.ok(frames <= 2 * 17, `within the cubes of one debt: ${frames} frames`)
  // The swap that made the last awaited cube whole lowered the debt too, to the cube after it.
  assert.equal(state.owed, 1, 'the view at rest owes it still: what it reads moves at each image')
  // The next image renews the debt, owed while one is: no cube a barrier draws for.
  oweCubes(state)
  assert.equal(state.owed, 2, 'renewed whole for the view at rest')
  assert.equal(state.awaited, 0, 'never for a barrier')
  restartCube(state)
  assert.equal(state.awaited, 1, 'a landing begins a cube a barrier draws for')
  while (state.awaited > 0 && frames < 200) {
    oweCubes(state)
    advanceCapture(state, SLICED)
    frames++
  }
  assert.equal(state.awaited, 0, 'made whole in its cube')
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

test('a barrier draws for the cubes the capture awaits, not for every cube it owes the view at rest', () => {
  const main = {},
    views = { main, active: main },
    capture = { capturing: false },
    sky = { owed: true, awaited: false }
  // No device: the session's first image not shown, its sky shown (`skyShown`).
  const rt = {
    views,
    capture,
    gpu: {},
    skyLight: { capture: sky },
  } as unknown as WebgpuPagesRuntime
  assert.equal(skyCaptureOwed(rt), true, 'the view at rest draws on')
  assert.equal(skyCubeAwaited(rt), false, 'a debt renewed at each image: no barrier image')
  sky.awaited = true
  assert.equal(skyCubeAwaited(rt), true)
  capture.capturing = true
  assert.equal(skyCubeAwaited(rt), false, 'a capture of the image aside')
})
