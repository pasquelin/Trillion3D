// The engine's side of a reference capture (`referenceStand.ts`) on a runtime of its own state: a
// sample's offset reaches the render matrices as the temporal pass's jitter does — a world point
// moves by the offset, in pixels, right and up — and never the engine camera; the hold asks no term
// owed to a clock; the exposure jumps then is kept; the samples' draws are forced; the release puts
// the view and every value the stand changed back, but what the page wrote since; a planar mirror in view, or in a
// sample's own image, refuses the reference, and so does a sample drawn with the temporal antialiasing on or a render
// scale other than 1, from the samples' start on.
import { FRAMES_NOT_DRAWN } from '../loop/imageCount.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createCadence, NEVER } from '../../diagnostic/time/gpu/cadence.ts'
import {
  ALL_ASKS,
  CAUSE,
  EVERY_IMAGE_TERMS,
  STANDING_ASKS,
  UNSETTLED_REASONS,
} from '../../diagnostic/why/names.ts'
import { taaRenderJitter, taaRenderMatrix, taaRenderProjection } from '../../post/taa/frame.ts'
import { NO_OVERRIDES } from '../backend/state/viewOverrides.ts'
import { createFrameHold } from '../revisions.ts'
import { standReference } from './referenceStand.ts'
import { setMainRenderScale } from '../backend/state/renderScale.ts'
import { setWebgpuTemporalAntialiasing } from '../../post/taa/prepare.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { originCamera as camera, pixelOf } from '../../post/taa/renderPixel.fixture.ts'

/** The samples' mean as the stand lends it (`createReferenceMean`): the lit image as it is, its
 *  destruction counted in `destroyed`. */
const destroyed: unknown[] = []
const meanOf = async () => {
  const mean = {
    add: (_: GPUCommandEncoder, lit: GPUTextureView) => lit,
    destroy: () => void destroyed.push(mean),
  }
  return mean
}

/** A runtime of the state the stand reads: its main view's render-scale bounds `bounds` (at 1 by default), the scale the
 *  page asked `scale` (none by default), its temporal antialiasing at `level` (off by default), its last image drawn at
 *  scale 1, its targets 8 × 4, lit (`beauty`) and drawn by no capture. */
function runtime(bounds = { auto: false, min: 1, max: 1 }, scale?: unknown, level = 'off') {
  const asked: unknown[] = [],
    jumps: unknown[] = [],
    broken: number[] = []
  const control = {
    bounds,
    asked: scale,
    // The last image drawn at 1; the bounds follow a fixed scale asked, as the view's own do, else stay those it was made at.
    drawn: 1,
    set: (next: unknown) =>
      void (asked.push(next),
      (control.asked = next),
      (control.bounds = typeof next === 'number' ? { auto: false, min: next, max: next } : bounds)),
  }
  const main = { scale: control, overrides: NO_OVERRIDES }
  const rt = {
    views: { main, active: main },
    run: {
      // 41 images counted, the frame ahead of them by a loading's frames not drawn.
      images: 41,
      frame: 41 + FRAMES_NOT_DRAWN,
      viewImages: 41,
      viewFrames: 41 + FRAMES_NOT_DRAWN,
      diagnostic: 'beauty',
      gate: {
        hold: createFrameHold(1, 0),
        temporalRevision: 7,
        resourcesChanged() {},
        breakView: (cause: number) => void broken.push(cause),
      },
    },
    capabilities: { unsupported: [] },
    capture: { capturing: false },
    context: {},
    gpu: {
      temporalLevel: level,
      targetSize: [8, 4],
      exposure: { jumpNext: (...args: unknown[]) => void jumps.push(args) },
    },
    timing: { forced: createCadence() },
  }
  return { rt: rt as unknown as WebgpuPagesRuntime, main, asked, jumps, broken }
}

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

test('the render scale is set to 1 wherever the page has not asked it already, whatever bounds the canvas holds', () => {
  assert.deepEqual(runtime().asked, [])
  for (const [bounds, scale] of [
    // A canvas that grew, no scale asked: its bounds at 1 now, below it at the next size.
    [{ auto: true, min: 1, max: 1 }, undefined],
    [{ auto: true, min: 0.5, max: 1 }, 'auto'],
    [{ auto: false, min: 0.5, max: 0.5 }, 0.5],
  ] as const) {
    const { rt, asked } = runtime(bounds, scale)
    standReference(rt, meanOf)
    assert.deepEqual(asked, [1], `${scale}`)
  }
  const kept = runtime(undefined, 1)
  standReference(kept.rt, meanOf)
  assert.deepEqual(kept.asked, [], 'a view the page asked at 1 keeps its hold')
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

test('the release gives back every value the stand changed: the render scale the page asked, the temporal antialiasing, the terms the hold asks', async () => {
  const { rt, main } = runtime({ auto: true, min: 0.5, max: 1 }, 'auto', 'max')
  const values = () => [main.scale.asked, rt.gpu.temporalLevel, rt.run.gate.hold.asks]
  const before = values()
  const stand = standReference(rt, meanOf)
  await stand.beginSamples()
  stand.sample({ x: 0.25, y: 0.25 })
  assert.deepEqual(values(), [1, 'off', STANDING_ASKS], 'stood')
  stand.release()
  assert.deepEqual(values(), before, 'given back')
})

test('a page that sets render scale 1 and the temporal antialiasing off while the capture draws keeps both after the release', async () => {
  const { rt, main } = runtime({ auto: true, min: 0.5, max: 1 }, 'auto', 'max')
  const stand = standReference(rt, meanOf)
  await stand.beginSamples()
  // The page's own writes, of the very values the stand set: written, they are the page's.
  setMainRenderScale(rt, 1)
  setWebgpuTemporalAntialiasing(rt, 'off')
  stand.release()
  assert.deepEqual([main.scale.asked, rt.gpu.temporalLevel], [1, 'off'])
})

test('a page that writes the temporal antialiasing off while the samples draw is not refused: its samples are drawn as the stand draws them', async () => {
  const { rt } = runtime({ auto: false, min: 1, max: 1 }, undefined, 'max')
  const stand = standReference(rt, meanOf)
  await stand.beginSamples()
  setWebgpuTemporalAntialiasing(rt, 'off')
  stand.sample({ x: 0.25, y: 0.25 })
  assert.doesNotThrow(() => stand.sampleDrawn())
  stand.release()
})

test('a sample drawn with the temporal antialiasing on, turned on again by the page, refuses the reference by name', async () => {
  const { rt } = runtime({ auto: false, min: 1, max: 1 }, undefined, 'max')
  const stand = standReference(rt, meanOf)
  await stand.beginSamples()
  stand.sample({ x: 0.25, y: 0.25 })
  stand.sampleDrawn()
  // The page turns the pass on again, from its panel: the samples' mean would take its history in.
  setWebgpuTemporalAntialiasing(rt, 'max')
  stand.sample({ x: 0.75, y: 0.75 })
  assert.throws(() => stand.sampleDrawn(), {
    code: 'REFERENCE_SETTINGS_CHANGED',
    details: { setting: 'temporalAntialiasing' },
  })
  stand.release()
})

test('a sample drawn at a render scale other than 1, written by the page, refuses the reference by name', async () => {
  const { rt, main } = runtime({ auto: false, min: 1, max: 1 }, undefined, 'off')
  const stand = standReference(rt, meanOf)
  await stand.beginSamples()
  setMainRenderScale(rt, 0.5)
  stand.sample({ x: 0.25, y: 0.25 })
  // The sample's frame drawn at the scale the page asked.
  main.scale.drawn = 0.5
  assert.throws(() => stand.sampleDrawn(), {
    code: 'REFERENCE_SETTINGS_CHANGED',
    details: { setting: 'renderScale' },
  })
  stand.release()
})

test('a render scale the page asks after a sample drawn at 1 does not refuse it: the scale read is the one drawn', async () => {
  const { rt } = runtime({ auto: false, min: 1, max: 1 }, undefined, 'off')
  const stand = standReference(rt, meanOf)
  await stand.beginSamples()
  stand.sample({ x: 0.25, y: 0.25 })
  setMainRenderScale(rt, 0.5)
  assert.doesNotThrow(() => stand.sampleDrawn())
  stand.release()
})

test('the temporal antialiasing turned on again during the hold refuses the reference at the samples’ start', async () => {
  const { rt } = runtime({ auto: false, min: 1, max: 1 }, undefined, 'max')
  const stand = standReference(rt, meanOf)
  setWebgpuTemporalAntialiasing(rt, 'max')
  await assert.rejects(stand.beginSamples(), { code: 'REFERENCE_SETTINGS_CHANGED' })
  stand.release()
})

test('the temporal antialiasing asked but bypassed by the view drawn (`no-temporal-aa`) does not refuse the samples', async () => {
  const { rt } = runtime(undefined, 1, 'off')
  const stand = standReference(rt, meanOf)
  setWebgpuTemporalAntialiasing(rt, 'max')
  Object.assign(rt.run, { diagnostic: 'no-temporal-aa' })
  await stand.beginSamples()
  stand.sample({ x: 0.25, y: 0.25 })
  assert.doesNotThrow(() => stand.sampleDrawn())
  stand.release()
})

test('a sample drawn below 1 while the scale asked is 1 is a view not held yet, its targets at 1 not granted', async () => {
  const { rt, main } = runtime(undefined, 1, 'off')
  const stand = standReference(rt, meanOf)
  await stand.beginSamples()
  stand.sample({ x: 0.25, y: 0.25 })
  main.scale.drawn = 0.75
  assert.throws(() => stand.sampleDrawn(), {
    code: 'REFERENCE_NOT_HELD',
    details: { reason: 'targetsAwaited', drawn: 0.75, verdict: null },
  })
  stand.release()
})

test('bounds below 1 that scale no targets, a capture drawn aside, do not refuse the samples’ start', async () => {
  const { rt, main } = runtime(undefined, 1, 'off')
  const stand = standReference(rt, meanOf)
  main.scale.bounds = { auto: true, min: 0.5, max: 1 }
  Object.assign(rt.capture, { capturing: true })
  await assert.doesNotReject(stand.beginSamples())
  Object.assign(rt.capture, { capturing: false })
  stand.release()
})
