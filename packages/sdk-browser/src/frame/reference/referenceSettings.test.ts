// The render scale and the temporal antialiasing under a reference's stand (`referenceStand.ts`): set to 1 and off
// where the page has not asked them so, given back at the release but what the page wrote since, the very value the
// stand set included; a sample drawn with the temporal antialiasing on or a render scale other than 1 refuses
// the reference capture by name, from the samples' start on.
import test from 'node:test'
import assert from 'node:assert/strict'
import { STANDING_ASKS } from '../../diagnostic/why/names.ts'
import { standReference } from './referenceStand.ts'
import { setMainRenderScale } from '../backend/state/renderScale.ts'
import { setWebgpuTemporalAntialiasing } from '../../post/taa/prepare.ts'
import { meanOf, runtime } from './referenceStand.fixture.ts'

test('the render scale is set to 1 wherever the page has not asked it already, whatever bounds the canvas holds', () => {
  assert.deepEqual(runtime().asked, [])
  for (const [bounds, scale] of [
    // A canvas that grew, no scale asked: its bounds at 1 now, below it at the next size.
    [{ auto: true, min: 1, max: 1 }, undefined],
    [{ auto: true, min: 0.5, max: 1 }, 'auto'],
    [{ auto: false, min: 0.5, max: 0.5 }, 0.5],
    // Bounds whose least is the engine's floor: at 1 on this canvas only.
    [{ auto: true, min: 1, max: 1 }, { max: 1 }],
    // `{ min: 1 }` alone: its maximum the display's default, 0.75 on a large canvas, its minimum
    // held under it (`renderScaleBounds`).
    [{ auto: true, min: 0.75, max: 0.75 }, { min: 1 }],
    // A page that wrote `world.renderScale = null`: the engine's own scale, as none is.
    [{ auto: true, min: 1, max: 1 }, null],
  ] as const) {
    const { rt, asked } = runtime(bounds, scale)
    standReference(rt, meanOf)
    assert.deepEqual(asked, [1], JSON.stringify(scale))
  }
  // Every form that asks 1 whatever the canvas, a scale above 1 kept at 1 (`renderScaleBounds`).
  for (const scale of [1, 2, { min: 1, max: 1 }, { min: 1.5, max: 1 }]) {
    const kept = runtime(undefined, scale)
    standReference(kept.rt, meanOf)
    assert.deepEqual(
      kept.asked,
      [],
      `${JSON.stringify(scale)}: a view the page asked at 1 keeps its hold`,
    )
  }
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
  const { rt } = runtime(undefined, undefined, 'max')
  const stand = standReference(rt, meanOf)
  await stand.beginSamples()
  setWebgpuTemporalAntialiasing(rt, 'off')
  stand.sample({ x: 0.25, y: 0.25 })
  assert.doesNotThrow(() => stand.sampleDrawn())
  stand.release()
})

test('a sample drawn with the temporal antialiasing on, turned on again by the page, refuses the reference capture by name', async () => {
  const { rt } = runtime(undefined, undefined, 'max')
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

test('a sample drawn at a render scale other than 1, written by the page, refuses the reference capture by name', async () => {
  const { rt, main } = runtime(undefined, undefined, 'off')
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
  const { rt } = runtime(undefined, undefined, 'off')
  const stand = standReference(rt, meanOf)
  await stand.beginSamples()
  stand.sample({ x: 0.25, y: 0.25 })
  setMainRenderScale(rt, 0.5)
  assert.doesNotThrow(() => stand.sampleDrawn())
  stand.release()
})

test('the temporal antialiasing turned on again during the hold refuses the reference capture at the samples’ start', async () => {
  const { rt } = runtime(undefined, undefined, 'max')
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

test('a hold ended before its targets at 1 are granted is a view not held, refused at the samples’ start before any mean is made', async () => {
  const { rt, main } = runtime(undefined, 1, 'off')
  const stand = standReference(rt, meanOf)
  // The hold's last image drawn at 0.75 though the scale asked is 1 (#1576).
  main.scale.drawn = 0.75
  await assert.rejects(stand.beginSamples(), {
    code: 'REFERENCE_NOT_HELD',
    details: { reason: 'targetsAwaited', drawn: 0.75, verdict: null },
  })
  assert.equal(main.overrides.mean, undefined, 'no mean made')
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
