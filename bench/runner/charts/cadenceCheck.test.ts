// The cadence chart's checker (`cadenceCheck.ts`) on site play reports shaped as `report.ts` writes
// them (schema 2): a steady beat bound by the GPU with no wait holds; a wavering beat, a GPU that
// bounds the frame and waits, a rate under 30 with room to lower the resolution each fail by name;
// a CPU that waits, a rate under 30 at the floor or at a fixed resolution hold. The loads it is
// played at are loads the chart's dials take.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { DrawnQuality } from '../../../packages/sdk-browser/src/modules/stats/index.ts'
import { cadence } from '../../kit/charts/cadence.ts'
import { DISPLAY } from '../sitePlay/options.ts'
import {
  CADENCE_LOADS,
  checkCadence,
  IDLE_MS,
  LEAST_RATE,
  passFailures,
  scaleFloor,
} from './cadenceCheck.ts'

/** The automatic resolution's floor on the display the site play opens, the boss's. */
const FLOOR = scaleFloor(DISPLAY)
/** A 120 Hz refresh, ms. */
const REFRESH = 1000 / 120

/** A quality drawn at `scale`, its resolution automatic where `dynamic`. */
const drawn = (scale: number, dynamic = true): DrawnQuality => ({
  preset: 'auto',
  groups: null,
  hardware: null,
  resolution: { mode: 'native', scale: null, dynamic, standard: !dynamic },
  render: { width: 1000, height: 700, scale },
})

/** A pass at `p50`/`p95` ms of interval, `rate` images a second, bound by `bound` with `waitMs`
 *  of wait, drawn at `quality`. */
const pass = (
  { p50 = 16.7, p95 = 17, rate = 60, bound = 'gpu', waitMs = 1 } = {},
  quality = drawn(0.8),
) => ({
  pass: 1,
  numbers: { images: 600, intervalMs: { p50, p95 }, refreshMs: REFRESH, rate, bound, waitMs },
  quality: { end: { quality } },
})

test('a steady beat, bound by the GPU with no wait, holds', () => {
  assert.deepEqual(passFailures(pass(), FLOOR), [])
})

test('a beat whose 95th percentile stands more than a refresh over its median wavers', () => {
  const [failure] = passFailures(pass({ p95: 16.7 + REFRESH + 0.1 }), FLOOR)
  assert.match(failure!, /the beat wavers/)
  assert.deepEqual(passFailures(pass({ p95: 16.7 + REFRESH - 0.1 }), FLOOR), [], 'within one')
})

// Mutant: the wait read whatever bounds the frame, red on the CPU's wait.
test('a GPU that bounds the frame waits a few milliseconds at most; a CPU that bounds it may wait', () => {
  const [failure] = passFailures(pass({ waitMs: IDLE_MS + 1 }), FLOOR)
  assert.match(failure!, /the GPU bounds the frame and waits/)
  assert.deepEqual(passFailures(pass({ waitMs: IDLE_MS + 1, bound: 'cpu' }), FLOOR), [])
})

test('under 30 images a second, the resolution must be at its floor or fixed', () => {
  const slow = { rate: LEAST_RATE - 5, p50: 40, p95: 41 }
  const [failure] = passFailures(pass(slow, drawn(FLOOR + 0.1)), FLOOR)
  assert.match(failure!, /above its floor/)
  assert.deepEqual(passFailures(pass(slow, drawn(FLOOR)), FLOOR), [], 'at the floor')
  assert.deepEqual(passFailures(pass(slow, drawn(1, false)), FLOOR), [], 'a fixed resolution')
})

test('a report is read path by path, its failing passes named, another schema refused', () => {
  const report = {
    schema: 'trillion3d-site-play/2',
    options: { display: DISPLAY },
    paths: [
      { name: 'steady', passes: [pass()] },
      { name: 'loaded', passes: [pass(), { ...pass({ waitMs: 9 }), pass: 2 }] },
    ],
  }
  const failed = checkCadence(report)
  assert.deepEqual(
    failed.map(({ path, pass: at }) => [path, at]),
    [['loaded', 2]],
  )
  assert.throws(() => checkCadence({ ...report, schema: 'trillion3d-site-play/1' }), /schema 2/)
})

test('the loads it is played at are loads the chart’s dials take', () => {
  for (const dial of ['gpuLoad', 'cpuLoad'] as const) {
    const [least = NaN, most = NaN] = cadence.controls![dial] as readonly number[]
    for (const load of CADENCE_LOADS[dial])
      assert.ok(load >= least && load <= most, `${dial} ${load}`)
  }
})
