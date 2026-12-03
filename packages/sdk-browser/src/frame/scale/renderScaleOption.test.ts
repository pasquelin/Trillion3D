import test from 'node:test'
import assert from 'node:assert/strict'
import { displayResolutionFraction } from './displayResolutionFraction.ts'
import { renderScaleBounds } from './renderScaleOption.ts'

/** A 720-tall display, where the default renders the display's own size. */
const HD = 1280 * 720,
  UHD = 3840 * 2160

test('a page asks the controller, its bounds, or one fixed scale — absent, the display’s default, guarded below its own size: what it asks within [⅓, 1]', () => {
  assert.deepEqual(renderScaleBounds('auto', HD), { auto: true, min: 0.5, max: 1 })
  assert.deepEqual(renderScaleBounds({ min: 0.7 }, HD), { auto: true, min: 0.7, max: 1 })
  assert.deepEqual(renderScaleBounds({ min: 0.9, max: 0.6 }, HD), {
    auto: true,
    min: 0.6,
    max: 0.6,
  })
  assert.deepEqual(renderScaleBounds({ min: 0.1, max: 2 }, HD), { auto: true, min: 1 / 3, max: 1 })
  assert.deepEqual(renderScaleBounds(0.67, HD), { auto: false, min: 0.67, max: 0.67 })
  assert.deepEqual(renderScaleBounds(0.4, HD), { auto: false, min: 0.4, max: 0.4 })
  assert.deepEqual(renderScaleBounds(0.1, HD), { auto: false, min: 1 / 3, max: 1 / 3 })
  assert.deepEqual(renderScaleBounds(undefined, HD), { auto: false, min: 1, max: 1 }, 'absent')
  assert.deepEqual(renderScaleBounds(Number.NaN, HD), { auto: false, min: 1, max: 1 }, 'NaN')
  assert.deepEqual(renderScaleBounds(1.5, UHD), { auto: false, min: 1, max: 1 })
  // Absent, the display's default, which also caps the controller.
  assert.equal(displayResolutionFraction(HD), 1)
  assert.equal(displayResolutionFraction(640 * 360), 1)
  assert.equal(displayResolutionFraction(UHD), 0.5)
  assert.ok(Math.abs(displayResolutionFraction(1920 * 1080) - Math.sqrt(1101600 / 2073600)) < 1e-9)
  assert.ok(Math.abs(displayResolutionFraction(7680 * 4320) - 1 / 3) < 1e-9)
  // A dense display's default is already 0.5: the controller may draw half its pixels below it.
  for (const pixels of [UHD, 7680 * 4320])
    assert.deepEqual(renderScaleBounds('auto', pixels), {
      auto: true,
      min: 0.5 * Math.SQRT1_2,
      max: 0.5,
    })
  assert.deepEqual(renderScaleBounds({ min: 0.1 }, UHD), { auto: true, min: 1 / 3, max: 0.5 })
  assert.deepEqual(
    renderScaleBounds(0.1, UHD),
    { auto: false, min: 1 / 3, max: 1 / 3 },
    'a fixed scale keeps a third, the coarsest mode’s',
  )
  assert.deepEqual(renderScaleBounds(1, UHD), { auto: false, min: 1, max: 1 }, 'native forced')
  // Absent below the display's own size, the default guarded down to the controller's floor
  // (`scaleGuarded.test.ts`).
  const guarded = { auto: true, min: 0.5 * Math.SQRT1_2, max: 0.5, guarded: true }
  assert.deepEqual(renderScaleBounds(undefined, UHD), guarded, 'absent')
  // The engine's own default never goes under half the display, where a page may ask a third.
  assert.deepEqual(
    renderScaleBounds(undefined, 7680 * 4320),
    guarded,
    'absent on 7680×4320, whose fraction is a third',
  )
})
