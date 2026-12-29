// The engine's side of a reference capture (`referenceStand.ts`) on a runtime of its own state: a
// sample's offset reaches the render matrices as the temporal pass's jitter does — a world point
// moves by the offset, in pixels, right and up — and never the engine camera; the hold asks no term
// owed to a clock; the exposure jumps then is kept; the samples' draws are forced; the release puts
// the view and what it lent back; a planar mirror in view, or in a sample's own image, refuses the reference. Its
// render scale and temporal antialiasing: `referenceSettings.test.ts`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { NEVER } from '../../diagnostic/time/gpu/cadence.ts'
import {
  ALL_ASKS,
  CAUSE,
  EVERY_IMAGE_TERMS,
  STANDING_ASKS,
  UNSETTLED_REASONS,
} from '../../diagnostic/why/names.ts'
import { taaRenderJitter, taaRenderMatrix, taaRenderProjection } from '../../post/taa/frame.ts'
import { beginNoiseImage } from '../render/noiseFrame.ts'
import { NO_OVERRIDES } from '../backend/state/viewOverrides.ts'
import { standReference } from './referenceStand.ts'
import { originCamera as camera, pixelOf } from '../../post/taa/renderPixel.fixture.ts'
import { destroyed, meanOf, runtime } from './referenceStand.fixture.ts'

test('a sample’s offset moves every world point by that many pixels, right and up, through the render matrices alone', async () => {
  const { rt, main } = runtime()
  const cam = camera(),
    point = [0.3, -0.2, -2, 1]
  const still = pixelOf(taaRenderMatrix(rt, cam), point, 8, 4)
  const stand = standReference(rt, meanOf)
  await stand.beginSamples()
  stand.sample({ x: 0.25, y: -0.375 })
  const moved = pixelOf(taaRenderMatrix(rt, cam), point, 8, 4)
  assert.ok(Math.abs(moved[0]! - still[0]! - 0.25) < 1e-12, 'x: the offset, in pixels')
  assert.ok(Math.abs(moved[1]! - still[1]! + 0.375) < 1e-12, 'y: the offset, up')
  assert.deepEqual([...taaRenderJitter(rt, new Float64Array(2))], [0.25, -0.375])
  const projection = taaRenderProjection(rt, cam, new Float64Array(16))
  assert.deepEqual(pixelOf(projection, point, 8, 4), moved, 'the projection the same')
  assert.equal(cam.viewProjection, cam.projection, 'the engine camera untouched')
  assert.deepEqual([...cam.projection], [...camera().projection])
  stand.release()
  assert.deepEqual(main.overrides, NO_OVERRIDES, 'the view given back')
  assert.deepEqual(pixelOf(taaRenderMatrix(rt, cam), point, 8, 4), still)
})

test('the hold asks no term nor work owed to a clock while the stand lasts', () => {
  const { rt } = runtime()
  const stand = standReference(rt, meanOf)
  const asked = rt.run.gate.hold.asks.terms.map((at) => EVERY_IMAGE_TERMS[at])
  assert.equal(rt.run.gate.hold.asks, STANDING_ASKS)
  const bit = (reason: string) => 1 << UNSETTLED_REASONS.indexOf(reason as never)
  assert.equal(rt.run.gate.hold.asks.reasons & bit('exposure'), 0, 'the exposure’s adaptation')
  for (const reason of ['finishing', 'texturesPending', 'shadowsPending', 'reflections'])
    assert.notEqual(rt.run.gate.hold.asks.reasons & bit(reason), 0, reason)
  for (const term of ['graphsAnimated', 'particles', 'finishAnimated'])
    assert.ok(!asked.includes(term as never), term)
  for (const term of ['surfaceAtlas', 'skyCubemaps', 'decals', 'clouds', 'hairDebug'])
    assert.ok(asked.includes(term as never), term)
  stand.release()
  assert.equal(rt.run.gate.hold.asks, ALL_ASKS)
})

test('a meter caught mid-adaptation at a view already held is brought to its target: the hold’s first frame draws its image, forced, and meters the jump', () => {
  const { rt, jumps } = runtime()
  assert.equal(rt.timing.forced.every, NEVER, 'a view held still draws no image of itself')
  const stand = standReference(rt, meanOf)
  stand.settleExposure()
  assert.equal(rt.timing.forced.every, 1, 'the frame the view would hold is drawn')
  assert.deepEqual(jumps, [[true, undefined]], 'and its exposure jumps to its target')
  stand.release()
  assert.equal(rt.timing.forced.every, NEVER)
})

test('the exposure jumps at each frame of the hold, is kept from the samples on, the draws forced until the release and the samples’ noise counted from their start', async () => {
  const { rt, jumps } = runtime()
  const stand = standReference(rt, meanOf)
  stand.settleExposure()
  stand.settleExposure()
  await stand.beginSamples()
  assert.deepEqual(jumps, [
    [true, undefined],
    [true, undefined],
    [false, 7],
  ])
  assert.equal(rt.timing.forced.every, 1)
  assert.equal(
    rt.run.gate.hold.noise.anchor,
    41,
    'the first sample at index 1, whatever the view held: counted from the images, not the frame',
  )
  stand.release()
  assert.equal(rt.timing.forced.every, NEVER)
})

test('the samples’ noise counts on from their start, a term unsettled among them settled again', async () => {
  const { rt } = runtime()
  const stand = standReference(rt, meanOf)
  await stand.beginSamples()
  const { hold } = rt.run.gate
  const dark = { surfaceAtlas: undefined, lights: { buffer: undefined }, gpu: {} }
  const gate = { hold: { noise: hold.noise, same: () => true, stable: true } }
  Object.assign(hold.noise, { lit: true, accumulating: false })
  const indices: number[] = []
  // The probes ask the second image again (`quiet` false), then stand.
  for (const quiet of [true, false, true, true]) {
    const run = { ...rt.run, gate }
    beginNoiseImage({ ...dark, run } as never, quiet, false)
    rt.run.viewImages++
    indices.push(rt.run.viewImages - hold.noise.anchor)
    await stand.landed(undefined as never)
  }
  assert.deepEqual(indices, [1, 2, 3, 4])
  stand.release()
})

test('a readback that lands after the release leaves the view’s noise alone: the wait a refused capture gave up tells it nothing', async () => {
  const { rt } = runtime()
  const stand = standReference(rt, meanOf)
  await stand.beginSamples()
  const late = stand.landed({ aborted: false })
  stand.release()
  const { noise } = rt.run.gate.hold
  Object.assign(noise, { anchor: 99, final: false })
  await late
  assert.equal(noise.anchor, 99, 'the play’s own anchor')
  assert.equal(noise.final, false)
})

test('the release takes back only the jitter it lent: an override the page wrote during the capture stays', () => {
  const { rt, main } = runtime()
  const stand = standReference(rt, meanOf)
  main.overrides = { ...main.overrides, reflections: false }
  stand.release()
  assert.equal(main.overrides.reflections, false, 'the page’s override')
  assert.equal(main.overrides.jitter, undefined, 'no jitter lent')
})

test('the release draws the view again, the image shown the reference', async () => {
  const { rt, broken } = runtime()
  const stand = standReference(rt, meanOf)
  await stand.beginSamples()
  stand.sample({ x: 0.375, y: -0.125 })
  assert.deepEqual(broken, [], 'nothing broken while the samples draw')
  stand.release()
  assert.deepEqual(broken, [CAUSE.referenceReleased])
})

test('the samples’ mean is lent to the main view from their start, taken back and destroyed at the release, an override the page wrote meanwhile kept', async () => {
  const { rt, main } = runtime()
  const stand = standReference(rt, meanOf)
  assert.equal(main.overrides.mean, undefined, 'none while the view holds')
  await stand.beginSamples()
  const lent = main.overrides.mean
  assert.ok(lent, 'lent from the samples on')
  main.overrides = { ...main.overrides, reflections: false }
  stand.release()
  assert.equal(main.overrides.mean, undefined, 'taken back')
  assert.equal(main.overrides.reflections, false, 'the page’s override')
  assert.equal(destroyed.at(-1), lent, 'its targets destroyed')
})

test('a planar mirror in view refuses the reference by name: at the stand before anything is stood, at the samples’ start and at a sample where one came into view', async () => {
  const refused = { code: 'REFERENCE_PLANAR_MIRROR', details: { mirror: 'floor' } }
  const at = runtime()
  assert.throws(() => standReference(at.rt, meanOf, () => 'floor'), refused)
  assert.equal(at.rt.timing.forced.every, NEVER, 'no draw forced')
  assert.equal(at.main.overrides, NO_OVERRIDES, 'nothing lent')
  assert.equal(at.rt.run.gate.hold.asks, ALL_ASKS, 'every term asked')
  let mirror: string | undefined
  const later = runtime()
  const stand = standReference(later.rt, meanOf, () => mirror)
  mirror = 'floor'
  await assert.rejects(stand.beginSamples(), refused)
  assert.equal(later.main.overrides.mean, undefined, 'no mean made')
  mirror = undefined
  await stand.beginSamples()
  stand.sample({ x: 0.25, y: 0.25 })
  mirror = 'floor'
  assert.throws(() => stand.sampleDrawn(), refused, 'the sample’s own image')
  stand.release()
})

test('the stand restarts the view’s sequences: its histories dropped and its noise counted from the hold’s first image', () => {
  // Without it the hold went on from a history as old as the machine's load had made it, and two drawings differed (#1573).
  const { rt, cuts, restarts } = runtime()
  const { noise } = rt.run.gate.hold
  assert.notEqual(noise.anchor, rt.run.viewImages)
  const stand = standReference(rt, meanOf)
  assert.equal(cuts.length, 1, 'the view cut, once')
  assert.equal(noise.anchor, rt.run.viewImages)
  // Its light too: the pages of the field given anew, the probes' pool emptied at the next image.
  assert.deepEqual(restarts, ['field'])
  assert.equal(rt.bounce.anew, true)
  stand.release()
})
