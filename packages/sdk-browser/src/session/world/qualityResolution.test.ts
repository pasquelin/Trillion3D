// The resolution a page writes is the one drawn and the one read back: each mode at the share
// `levels()` names, fixed or as a dynamic maximum, turbo at a third; the native mode dynamic up to
// the display's own size, the engine's own made dynamic (`AUTO_RESOLUTION`) up to the view's share,
// the engine's own (`STANDARD_RESOLUTION`) guarded from that share down to the floor of `'auto'`.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { renderScaleBounds } from '../../frame/scale/renderScaleOption.ts'
import {
  AUTO_RESOLUTION,
  MIN_RENDER_SCALE,
  RESOLUTION_MODE_NAMES,
  STANDARD_RESOLUTION,
} from '../../../../sdk-core/src/runtime/qualityNames.ts'
import { renderScaleOf, type QualityResolution } from './quality.ts'
import { asRead, quality } from './quality.fixture.ts'

/** Drawing buffers 720 tall, 1920×1080, 2880×1800, 3840×2160 and 7680×4320. */
const DISPLAYS = [1280 * 720, 1920 * 1080, 2880 * 1800, 3840 * 2160, 7680 * 4320]

/** The bounds `resolution` is drawn within on a display of `pixels`. */
const drawn = (resolution: QualityResolution, pixels: number) =>
  renderScaleBounds(renderScaleOf(resolution), pixels)

test('each mode is drawn at the share levels() names, fixed or as a dynamic maximum', () => {
  const { resolution } = quality().quality.levels()
  for (const pixels of DISPLAYS)
    for (const mode of RESOLUTION_MODE_NAMES) {
      const share = resolution[mode],
        named = `${mode} on ${pixels} pixels`
      assert.deepEqual(drawn({ mode }, pixels), { auto: false, min: share, max: share }, named)
      assert.equal(drawn({ mode, dynamic: true }, pixels).max, share, `${named}, dynamic`)
    }
  assert.equal(resolution.turbo, 1 / 3)
  assert.equal(MIN_RENDER_SCALE, 1 / 3, 'the least a page asks: the coarsest mode’s')
  assert.deepEqual(
    drawn({ mode: 'turbo', dynamic: true }, 1920 * 1080),
    { auto: true, min: 1 / 3, max: 1 / 3 },
    'turbo dynamic: a third, no lower',
  )
  assert.deepEqual(
    drawn({ mode: 'fast', dynamic: true }, 1280 * 720),
    { auto: true, min: 1 / 3, max: 0.5 },
    'half of the mode, a third at least',
  )
  for (const asked of [0.2, { min: 0.1, max: 0.2 }])
    assert.deepEqual(
      renderScaleBounds(asked, 1920 * 1080),
      { auto: typeof asked === 'object', min: 1 / 3, max: 1 / 3 },
      `${JSON.stringify(asked)}: a page's own scale at a third at least`,
    )
})

test('the native mode dynamic reaches the display’s size; the engine’s own dynamic, the view’s share; the engine’s own guarded below the display’s size, fixed at it', () => {
  for (const pixels of DISPLAYS) {
    const named = `on ${pixels} pixels`,
      share = renderScaleBounds(undefined, pixels).max,
      floor = renderScaleBounds('auto', pixels).min
    assert.deepEqual(drawn({ mode: 'native', dynamic: true }, pixels), {
      auto: true,
      min: 0.5,
      max: 1,
    })
    assert.equal(renderScaleOf(AUTO_RESOLUTION), 'auto', named)
    assert.deepEqual(drawn(AUTO_RESOLUTION, pixels), renderScaleBounds('auto', pixels), named)
    assert.equal(drawn(AUTO_RESOLUTION, pixels).max, share, `${named}: the display’s default`)
    // The engine's own asks no scale: the display's default, held at 30 images a second and
    // lowered to the floor of `'auto'` only to hold them; the display's own size stays fixed.
    assert.equal(renderScaleOf(STANDARD_RESOLUTION), undefined, named)
    assert.deepEqual(
      drawn(STANDARD_RESOLUTION, pixels),
      share < 1
        ? { auto: true, min: floor, max: share, guarded: true }
        : { auto: false, min: 1, max: 1 },
      `${named}: the engine’s own`,
    )
  }
  assert.deepEqual(drawn(STANDARD_RESOLUTION, 1280 * 720), { auto: false, min: 1, max: 1 })
  assert.equal(drawn(STANDARD_RESOLUTION, 1920 * 1080).guarded, true, 'guarded on 1920×1080')
  assert.equal(drawn(STANDARD_RESOLUTION, 1920 * 1080).min, 0.5, 'down to half the display')
  assert.ok(Math.abs(drawn(AUTO_RESOLUTION, 1920 * 1080).max - 0.729) < 1e-3, 'about 73 %')
  assert.equal(drawn(AUTO_RESOLUTION, 3840 * 2160).max, 0.5)
})

test('world.quality.resolution reads back what was written', () => {
  const { quality: q } = quality()
  const written: QualityResolution[] = [
    STANDARD_RESOLUTION,
    AUTO_RESOLUTION,
    ...RESOLUTION_MODE_NAMES.flatMap((mode) => [
      { mode, dynamic: false },
      { mode, dynamic: true },
    ]),
    { mode: 'native', scale: 0.8, dynamic: true },
    { mode: 'native', scale: 0.4, dynamic: false },
  ]
  for (const resolution of written) {
    q.resolution = resolution
    assert.deepEqual(asRead(q.resolution), asRead(resolution), JSON.stringify(resolution))
  }
  q.resolution = AUTO_RESOLUTION
  const auto = asRead(q.resolution)
  q.resolution = { mode: 'native', dynamic: true }
  assert.notDeepEqual(asRead(q.resolution), auto, 'the native mode dynamic is not the automatic')
})
