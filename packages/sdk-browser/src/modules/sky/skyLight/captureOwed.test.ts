// What the real-time capture reads moved (a face of the sky meshes that shows a sky that moved): the
// main view draws on until a cube begun after the move is the ready one, which a still world's hold
// would otherwise cut short. A barrier draws for the cubes of one debt at most: a debt its own images
// renew (the clouds' drift under the real clock) would draw it images for ever.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  advanceCapture,
  cubesAwaited,
  newCaptureState,
  oweCubes,
  restartCube,
  type CaptureState,
  type CubeBarrier,
} from './schedule.ts'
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
  oweCubes(state, 'change')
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

/** The most images a barrier is let draw here: one that chases what moves after it never ends. */
const BOUND = 200
/** The barrier a test's answers belong to (`CubeBarrier`): one read per test, each test's own
 *  capture state its key. */
const BARRIER: CubeBarrier = new Map()

/** A barrier over `state` as a flush runs it: its answer asked before each image (`cubesAwaited`),
 *  `move` told in each image before its step, as `encodeCapture` tells a move. The images drawn. */
function barrierImages(state: CaptureState, move: () => void) {
  let images = 0
  for (; images < BOUND && cubesAwaited(state, true, BARRIER); images++) {
    move()
    advanceCapture(state, SLICED)
  }
  return images
}

test('a debt the images renew — a look that moves at each, the clouds drifting — is awaited by a barrier for the cubes of one debt at most', () => {
  const state = sliced()
  for (let frame = 0; frame < 5; frame++) advanceCapture(state, SLICED)
  oweCubes(state, 'renewed')
  // Owed again before each step, as the look of a drifting sky tells it (`encodeCapture`).
  const renew = () => oweCubes(state, 'renewed')
  let images = barrierImages(state, renew)
  assert.ok(
    images > 16,
    `a debt made while none is owed: past the cube under way, ${images} images`,
  )
  assert.ok(images <= 2 * 17, `within the cubes of one debt: ${images} images`)
  // The swap that made the awaited cube ready lowered the debt too, to the cube after it.
  assert.equal(state.owed, 1, 'the view at rest owes it still: what it reads moves at each image')
  // The next image renews the debt, owed while one is: no cube a barrier draws for.
  renew()
  assert.equal(state.owed, 2, 'renewed whole for the view at rest')
  assert.equal(cubesAwaited(state, true, BARRIER), false, 'never for a barrier')
  restartCube(state)
  images = barrierImages(state, renew)
  assert.ok(images > 0, 'a landing begins a cube a barrier draws for')
  assert.ok(images <= 17, `made whole in its cube: ${images} images`)
})

// A sun or backdrop slider dragged owes the cubes at each image; a page's read right after the drag
// stops must end on the cube that holds the last position. Before, a change made while a debt was
// paid raised nothing: the barrier ended on what was left of the old debt, a cube begun before the
// change, so the image read showed a sky light of an earlier position.
test('a change made while a debt is paid is awaited whole: the barrier ends on the cube that holds it', () => {
  const state = sliced()
  for (let frame = 0; frame < 5; frame++) advanceCapture(state, SLICED)
  oweCubes(state, 'change')
  // One swap: the debt is paid down to the cube that holds that first change.
  let frames = 0
  while (state.owed === 2 && frames < 100) {
    advanceCapture(state, SLICED)
    frames++
  }
  assert.equal(state.owed, 1)
  // A few steps into that cube, begun before the change that comes now; the read right after it.
  for (let frame = 0; frame < 5; frame++) advanceCapture(state, SLICED)
  oweCubes(state, 'change')
  let swaps = 0
  frames = 0
  while (cubesAwaited(state, true, BARRIER) && frames < 100) {
    const ready = state.ready
    advanceCapture(state, SLICED)
    if (state.ready !== ready) swaps++
    frames++
  }
  assert.equal(swaps, 2, 'awaited until a cube begun after the change is the ready one')
  assert.ok(frames > 16, `past the cube begun before it: ${frames} frames`)
  assert.equal(state.owed, 0, 'nothing left owed of it')
})

// A video playing behind a real-time capture, or a page moving the sun at each image, changes what
// the capture reads at every image, the world's loop drawing images during the barrier's own waits.
// Before, each change raised the cubes a barrier draws for again: a page's flush never ended.
test('a change made at each image is never chased: the barrier ends on the cube that holds the state of its first answer', () => {
  const state = sliced()
  for (let frame = 0; frame < 5; frame++) advanceCapture(state, SLICED)
  oweCubes(state, 'change')
  const read = state.changes
  const images = barrierImages(state, () => oweCubes(state, 'change'))
  assert.ok(images < BOUND, `the barrier ended: ${images} images`)
  assert.ok(images <= 2 * 17, `within the cubes of the change it began on: ${images} images`)
  assert.ok(state.stamps[state.ready] >= read, 'the ready cube holds the change the read began on')
  assert.ok(state.changes > read, 'moves made meanwhile')
  assert.equal(state.owed, 1, 'still owed to the view at rest: the cube after the one read')
})

// A program the capture draws with lands between two answers of a barrier, in the image that made
// the cube of the read's change the ready one: the image the read ends on is drawn with it.
test('a program landing while a barrier waits is awaited too: the barrier ends on the cube begun with it', () => {
  const state = sliced()
  for (let frame = 0; frame < 5; frame++) advanceCapture(state, SLICED)
  oweCubes(state, 'change')
  assert.equal(cubesAwaited(state, true, BARRIER), true, 'the read begins on the change')
  // Its images step the capture until the cube that holds the change is the ready one…
  let frames = 0
  while (state.owed > 0 && frames < 100) {
    advanceCapture(state, SLICED)
    frames++
  }
  // … and a program lands in the last of them, before the barrier's next answer.
  restartCube(state)
  const landed = state.changes
  const images = barrierImages(state, () => {})
  assert.ok(images > 0, 'the cube begun with the program awaited')
  assert.ok(images <= 17, `one cube: ${images} images`)
  assert.ok(state.stamps[state.ready] >= landed, 'the ready cube begun with the program')
})

// A page that flushes in a loop while the sky moves at each image: a flush begins every few images,
// each newer than those under way, each asked before every image. Before, the barriers under way
// shared the newest one's count: each newer one noted the moves counted then, and an older one
// chased them, never ending while the page flushed.
test('a barrier under way is never raised by newer ones: under a page flushing in a loop over a moving sky, it ends on the cube of its own first answer', () => {
  const state = sliced()
  for (let frame = 0; frame < 5; frame++) advanceCapture(state, SLICED)
  oweCubes(state, 'change')
  const read = state.changes
  const oldest: CubeBarrier = new Map()
  const open = [oldest]
  let images = 0
  for (; images < BOUND && cubesAwaited(state, true, oldest); images++) {
    // A newer flush every four images; each under way asks before the image, as the oldest does.
    if (images % 4 === 0) open.push(new Map())
    for (const barrier of open) cubesAwaited(state, true, barrier)
    oweCubes(state, 'change')
    advanceCapture(state, SLICED)
  }
  assert.ok(images <= 2 * 17, `the oldest ended within the cubes of its first answer: ${images}`)
  assert.equal(oldest.get(state), read, 'its own count, never a newer one’s')
})

test('a renewed debt — the clouds drifting — after a change still ends within the cubes of one debt', () => {
  const state = sliced()
  for (let frame = 0; frame < 5; frame++) advanceCapture(state, SLICED)
  oweCubes(state, 'change')
  // The clouds drift at each image: renewed, never raising what a barrier draws for.
  const images = barrierImages(state, () => oweCubes(state, 'renewed'))
  assert.ok(images > 0)
  assert.ok(images <= 2 * 17, `within the cubes of the change's debt: ${images} images`)
})

test('a capture drawn whole in a frame owes nothing past that frame', () => {
  const state = newCaptureState()
  advanceCapture(state, { ...SLICED, timeSlice: false })
  oweCubes(state, 'change')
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
    answer = { awaited: false },
    sky = { owed: true, awaited: () => answer.awaited }
  // No device: the session's first image not shown, its sky shown (`skyShown`).
  const rt = {
    views,
    capture,
    gpu: {},
    run: {},
    skyLight: { capture: sky },
  } as unknown as WebgpuPagesRuntime
  const barrier: CubeBarrier = new Map()
  assert.equal(skyCaptureOwed(rt), true, 'the view at rest draws on')
  assert.equal(skyCubeAwaited(rt, barrier), false, 'a debt renewed at each image: no barrier image')
  answer.awaited = true
  assert.equal(skyCubeAwaited(rt, barrier), true)
  capture.capturing = true
  assert.equal(skyCubeAwaited(rt, barrier), false, 'a capture of the image aside')
})
