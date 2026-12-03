// The noise's clock counts the images drawn since the surface atlas's light began, zero before, so that a world which drew one image more
// before the start meets the same noise at its hold as one that did not.
import test from 'node:test'
import assert from 'node:assert/strict'
import { noiseFrame } from './noiseFrame.ts'
import { STOCHASTIC_SLOTS } from '../../post/taa/frameState.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { phasesOf, session } from './noiseFrame.fixture.ts'

const world = (frame: number, lighting?: { begunAt?: number } | null, lit = true) =>
  ({
    run: { frame, images: frame },
    context: {},
    surfaceAtlas: lighting === null ? undefined : { lighting },
    lights: { buffer: lit ? {} : undefined, store: { unlit: false } },
    gpu: {},
  }) as unknown as WebgpuPagesRuntime

test('zero before the light begins, the images drawn since after', () => {
  assert.equal(noiseFrame(world(7, {})), 0, 'a cache whose light has not begun')
  assert.equal(noiseFrame(world(7, undefined)), 0, 'a cache with no lighting state yet')
  assert.equal(noiseFrame(world(278, { begunAt: 11 })), 267)
})

test('two worlds, one drawing an image more before the start, share the clock at their hold', () => {
  const cold = world(278, { begunAt: 11 }),
    warm = world(277, { begunAt: 10 })
  assert.equal(noiseFrame(cold), noiseFrame(warm))
})

test('a session with no surface atlas follows the image number', () => {
  assert.equal(noiseFrame(world(41, null)), 41)
})

test('a light that can never begin leaves the noise on the image number, not frozen at zero', () => {
  assert.equal(noiseFrame(world(41, {}, false)), 41, 'no light buffer: nothing to light')
  const unlit = world(41, {}) as unknown as { lights: { store: { unlit: boolean } } }
  unlit.lights.store.unlit = true
  assert.equal(noiseFrame(unlit as unknown as WebgpuPagesRuntime), 41, 'a store with no lit light')
  assert.equal(noiseFrame(world(41, {})), 0, 'a light that will begin: zero meanwhile')
})

test('a session that freezes its temporal sequences reads the noise at zero whatever the image', () => {
  const frozen = (frame: number, lighting?: { begunAt?: number } | null) => {
    const rt = world(frame, lighting)
    rt.context.freezeTemporalSequences = true
    return rt
  }
  assert.equal(noiseFrame(frozen(278, { begunAt: 11 })), 0)
  assert.equal(noiseFrame(frozen(41, null)), 0, 'a session with no surface atlas')
  assert.equal(noiseFrame(world(278, { begunAt: 11 })), 267, 'unfrozen: unchanged')
})

test('the noise turns with every image while the view moves, and counts from the last change once the view has been calm for a cycle: a world that moved a hundred images and one set there meet the same noise at their hold', () => {
  const moved = session((frame) => frame <= 100),
    posed = session((frame) => frame <= 1)
  assert.deepEqual(
    phasesOf(moved, 1, 3),
    [0, 1, 2],
    'moving: the clock advances at each image from the start of the burst',
  )
  const afterMove = phasesOf(moved, 4, 100 + STOCHASTIC_SLOTS + 5)
  assert.equal(
    afterMove[100 + STOCHASTIC_SLOTS - 1 - 4],
    100 + STOCHASTIC_SLOTS - 2,
    'within the cycle after the last change: no break, still counted from the burst’s start',
  )
  assert.equal(afterMove.at(-1), STOCHASTIC_SLOTS + 5, 'past it, counted from the last change')
  assert.equal(
    phasesOf(posed, 1, 1 + STOCHASTIC_SLOTS + 5).at(-1),
    STOCHASTIC_SLOTS + 5,
    'the same, for a world that never moved after its opening',
  )
})

test('a view that changes every other image meets every phase of the cycle and never a short one', () => {
  const world = session((frame) => frame % 2 === 0)
  const phases = phasesOf(world, 1, 40)
  assert.deepEqual(
    phases,
    Array.from({ length: 40 }, (_, k) => k),
    'the index advances at every image, calm or not',
  )
  assert.equal(new Set(phases.map((phase) => phase % STOCHASTIC_SLOTS)).size, STOCHASTIC_SLOTS)
})

test('a change followed by a calm cycle counts from itself, whatever the images before it', () => {
  const early = session((frame) => frame <= 1 || frame === 10),
    late = session((frame) => frame <= 1 || frame === 50)
  assert.equal(phasesOf(early, 1, 10 + STOCHASTIC_SLOTS + 3).at(-1), STOCHASTIC_SLOTS + 3)
  assert.equal(phasesOf(late, 1, 50 + STOCHASTIC_SLOTS + 3).at(-1), STOCHASTIC_SLOTS + 3)
})

test('established at phase 37: one image is drawn at zero, then the view is held', () => {
  const world = session((frame) => frame <= 3)
  assert.equal(phasesOf(world, 1, 40).at(-1), 37, 'established at phase 37')
  assert.deepEqual(
    world.image(41, true),
    { final: true, phase: 0 },
    'the final image meets the canonical phase',
  )
  assert.deepEqual(
    world.image(42, true, false),
    { final: false, phase: 1 },
    'held: nothing more is drawn',
  )
})

test('two worlds of different histories hold the same phase', () => {
  const quick = session((frame) => frame <= 1),
    slow = session((frame) => frame <= 90)
  phasesOf(quick, 1, 10)
  phasesOf(slow, 1, 120)
  assert.deepEqual(quick.image(11, true), { final: true, phase: 0 })
  assert.deepEqual(slow.image(121, true), { final: true, phase: 0 })
})
