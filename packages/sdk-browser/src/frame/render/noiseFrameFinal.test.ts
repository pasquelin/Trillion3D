// The final image of the noise cycle: what ends an establishment, what starts a new one.
import test from 'node:test'
import assert from 'node:assert/strict'
import { beginNoiseImage } from './noiseFrame.ts'
import { isFinalImage } from './finalImage.ts'
import { createFrameHold } from '../revisions.ts'
import { STOCHASTIC_SLOTS } from '../../post/taa/frameState.ts'
import { phasesOf, session } from './noiseFrame.fixture.ts'

test('a change after the final image starts a new establishment: its images are drawn within the cycle, and it ends on a new final image', () => {
  const world = session((frame) => frame === 1 || frame === 30)
  phasesOf(world, 1, 9)
  assert.deepEqual(world.image(10, true), { final: true, phase: 0 })
  assert.equal(world.image(29, true, false).final, false)
  assert.deepEqual(
    world.image(30, true),
    { final: false, phase: 0 },
    'the image that changes asks nothing, and counts from itself',
  )
  assert.deepEqual(
    world.image(31, true),
    { final: true, phase: 1 },
    'drawn for the clock, within the cycle: no break',
  )
  for (let frame = 32; frame < 30 + STOCHASTIC_SLOTS; frame++) world.image(frame, true)
  assert.deepEqual(
    world.image(30 + STOCHASTIC_SLOTS, true),
    { final: true, phase: 0 },
    'a new final image',
  )
})

test('a term unsettled again after the final image: the establishment that follows jumps again', () => {
  const world = session((frame) => frame <= 1)
  phasesOf(world, 1, 9)
  assert.deepEqual(world.image(10, true), { final: true, phase: 0 })
  assert.equal(world.image(11).final, false, 'drawn again, not as a final image')
  assert.equal(world.image(12).final, false)
  assert.deepEqual(
    world.image(13, true),
    { final: true, phase: 0 },
    'the next establishment ends on its own final image',
  )
  assert.equal(world.image(14, true, false).final, false)
})

test('a final image drawn before the light began is not the final one: the establishment that follows jumps again, and the held image meets zero', () => {
  const lighting: { begunAt?: number } = {}
  const world = session()
  Object.assign(world.rt, {
    surfaceAtlas: { lighting },
    lights: { buffer: {}, store: { unlit: false } },
  })
  // A cycle of images over, established, but the light that can begin has not: no final image yet, the clock waits at zero.
  phasesOf(world, 1, 9)
  assert.deepEqual(world.image(10, true), { final: false, phase: 0 })
  lighting.begunAt = 50
  // The light beginning is a change: its establishment goes through a cycle of the noise, then ends on the final image.
  assert.deepEqual(world.image(60, true), { final: false, phase: 0 })
  for (let frame = 61; frame < 60 + STOCHASTIC_SLOTS; frame++) world.image(frame, true)
  assert.deepEqual(
    world.image(60 + STOCHASTIC_SLOTS, true),
    { final: true, phase: 0 },
    'after the light began: the final image',
  )
  assert.deepEqual(
    world.image(61 + STOCHASTIC_SLOTS, true, false),
    { final: false, phase: 1 },
    'then the view is held',
  )
  // A light that begins after an image that was final for the rest: the next establishment jumps again.
  lighting.begunAt = 90
  assert.deepEqual(world.image(100, true), { final: true, phase: 0 })
})

test('a change made while an image was drawn is a change: the clock counts the establishment from the image after it, in every world', () => {
  const late = session(
      () => false,
      (frame) => frame === 30,
    ),
    early = session(
      () => false,
      (frame) => frame === 12,
    )
  assert.equal(
    phasesOf(late, 1, 40).at(-1),
    40 - 31,
    'a tile landed during image 30: the establishment counts from image 31',
  )
  assert.equal(
    phasesOf(early, 1, 40).at(-1),
    40 - 13,
    'and from 13 for one that landed during image 12',
  )
})

test('each view has its own establishment: a side view drawn between two images of the main one does not end the main view’s final image', () => {
  const main = session()
  const gate = main.rt.run.gate as { hold: ReturnType<typeof createFrameHold> }
  const mainHold = gate.hold
  phasesOf(main, 1, 9)
  assert.equal(main.image(10, true).final, true, 'the main view’s final image')
  // The side view is drawn: its own witness is the gate’s meanwhile, and it draws every image (not quiet).
  gate.hold = createFrameHold(1, 0)
  main.rt.run.frame = main.rt.run.images = main.rt.run.viewFrames = main.rt.run.viewImages = 11
  assert.equal(beginNoiseImage(main.rt, false, true), false)
  gate.hold = mainHold
  assert.equal(
    main.image(12, true, false).final,
    false,
    'the main view is held: its final image stands',
  )
})

test('a view with no temporal pass has no cycle to go through: its final image follows its last change at once', () => {
  const world = session((frame) => frame <= 1)
  world.mode.accumulating = false
  phasesOf(world, 1, 2)
  assert.deepEqual(world.image(3, true), { final: true, phase: 0 })
  assert.equal(world.image(4, true, false).final, false)
})

test('the temporal pass turning on is a change of the noise: its cycle counts from it', () => {
  const world = session((frame) => frame <= 1)
  world.mode.accumulating = false
  phasesOf(world, 1, 20)
  assert.deepEqual(
    world.image(21, true),
    { final: true, phase: 0 },
    'no cycle without a temporal pass',
  )
  world.mode.accumulating = true
  assert.deepEqual(
    world.image(22, true),
    { final: false, phase: 0 },
    'the image it turns on asks nothing',
  )
  for (let frame = 23; frame < 22 + STOCHASTIC_SLOTS; frame++) {
    world.image(frame, true)
    assert.equal(
      isFinalImage(world.rt.run),
      false,
      'drawn within the cycle, not as the final image',
    )
  }
  assert.deepEqual(world.image(22 + STOCHASTIC_SLOTS, true), { final: true, phase: 0 })
})

test('an isolated change counts from itself, whatever the images before it', () => {
  const early = session((frame) => frame <= 1 || frame === 20),
    late = session((frame) => frame <= 1 || frame === 80)
  assert.equal(phasesOf(early, 1, 20).at(-1), 0)
  assert.equal(phasesOf(late, 1, 80).at(-1), 0)
})

test('a term unsettled again after the final image continues the index from it, without a jump', () => {
  const world = session((frame) => frame <= 1)
  phasesOf(world, 1, STOCHASTIC_SLOTS + 1)
  assert.deepEqual(world.image(STOCHASTIC_SLOTS + 2, true), { final: true, phase: 0 })
  assert.deepEqual(world.image(STOCHASTIC_SLOTS + 3), { final: false, phase: 1 })
  assert.deepEqual(world.image(STOCHASTIC_SLOTS + 4), { final: false, phase: 2 })
})

test('the light beginning drops the temporal history, accumulated on a noise frozen at zero, and is a change', () => {
  const lighting: { begunAt?: number } = {}
  const world = session()
  Object.assign(world.rt, {
    surfaceAtlas: { lighting },
    lights: { buffer: {}, store: { unlit: false } },
  })
  const taa = world.rt.gpu.temporal!.frame
  phasesOf(world, 1, 20)
  taa.hasHistory = true
  taa.accumulated = 22
  lighting.begunAt = 20
  const next = world.image(21, true)
  assert.equal(taa.hasHistory, false, 'the history starts again')
  assert.equal(next.final, false, 'a change: no final image on it')
})
