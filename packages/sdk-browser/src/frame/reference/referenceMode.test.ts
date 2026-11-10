import test from 'node:test'
import assert from 'node:assert/strict'
import { referenceOptions } from './referenceMode.ts'
import { REFERENCE_APPROXIMATIONS } from './referenceApproximations.ts'
import { imageTimeMs } from '../../materials/graph/clocks.ts'

const BOSS = { manifestUrl: 'm.json', width: 1728, height: 1117, pixelRatio: 2 }

test('outside reference mode, the options are the page’s own, untouched', () => {
  const options = { ...BOSS, renderScale: 'auto' as const }
  const opened = referenceOptions(options)
  assert.equal(opened.options, options)
  assert.equal(opened.reference, null)
})

test('reference mode switches off every approximation it names, whatever the page asked', () => {
  const asked = { ...BOSS, reference: true, renderScale: 0.5, temporalAntialiasing: true }
  const { options, reference } = referenceOptions(asked)
  assert.deepEqual(reference?.approximations, REFERENCE_APPROXIMATIONS)
  assert.deepEqual(
    [...REFERENCE_APPROXIMATIONS],
    ['renderScale', 'temporalReuse', 'shadowResolution', 'supersampling', 'wallClock'],
  )
  assert.equal(options.renderScale, 1, 'renderScale: the display itself')
  assert.equal(options.temporalAntialiasing, false, 'temporalReuse: no jitter, no history')
  assert.equal(reference?.samples, 64, 'supersampling: 8 × 8 whole frames by default')
  assert.equal(options.pixelRatio, 2, 'the canvas keeps the display’s pixels')
  assert.equal(options.cutViewCaptureDelay, undefined, 'no tile run-up is asked')
})

test('an interactive session opens in reference mode: its capture holds the loop', () => {
  assert.ok(referenceOptions({ ...BOSS, reference: true, interactive: true }).reference)
})

test('the page asks another factor or hold limit; a value that is no whole number is refused by name', () => {
  const { reference } = referenceOptions({ ...BOSS, reference: { factor: 4, holdFrames: 90 } })
  assert.deepEqual(
    [reference?.factor, reference?.samples, reference?.holdFrames, reference?.last],
    [4, 16, 90, null],
  )
  for (const asked of [{ factor: 0 }, { factor: 2.5 }, { holdFrames: -1 }, { factor: NaN }])
    assert.throws(() => referenceOptions({ ...BOSS, reference: asked }), {
      code: 'INVALID_REFERENCE',
    })
})

test('the image clock is the wall clock outside the mode and the world’s clock, which stands, inside it', () => {
  const worldClock = () => 12.5
  const wall = performance.now()
  assert.ok(imageTimeMs({ context: { worldClock } }) >= wall)
  assert.equal(imageTimeMs({ context: { worldClock, referenceClock: true } }), 12500)
  // No world, no clock to follow: the wall clock still.
  assert.ok(imageTimeMs({ context: { referenceClock: true } }) >= wall)
})
