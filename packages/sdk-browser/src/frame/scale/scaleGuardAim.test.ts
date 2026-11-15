// The default fraction's guard's aim and bounds (`scaleGuard.ts` `aimGuard`): the frames the
// fewest whole refreshes its image's times hold, its target and its room the slowest aim's
// interval less the work beside the image and the times' own sway — where its aim was the slowest
// whatever the times and both bounds a share of that interval, a tenth off it and a tenth off that:
// the boss's frame on a 216 Hz display, 22 ms of GPU beside 4.5, took seven refreshes, the device
// idle 6 ms of each, and the rung above it was never taken.
import test from 'node:test'
import assert from 'node:assert/strict'
import { aimGuard, createScaleGuard, judgeGuard } from './scaleGuard.ts'
import { createAimReading } from './scaleAim.ts'
import { HZ120, HZ216 } from './scaleFit.fixture.ts'
import { createDynamicResolution, newestCosts, recordFrame } from './dynamicResolution.ts'
import { DYNAMIC_RESOLUTION_RULES } from '../../../../sdk-core/src/contracts/dynamicResolutionOptions.ts'
import { resolveSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'

/** The default fraction, its floor and the rung of the floor, as `armGuard` gives them. */
const MAX = 0.6,
  FLOOR = 0.3,
  LAST = 8

/** A guard at `rung` that read the GPU times `times` drawn there, on a refresh of `period` ms
 *  beside `beside` ms of the device's own: its aim and bounds read (`aimGuard`). */
function guardOf(times: readonly number[], rung: number, period: number, beside: number) {
  const g = createScaleGuard(true),
    scale = MAX * (1 - rung / 16),
    h = createDynamicResolution(),
    rules = resolveSettings(DYNAMIC_RESOLUTION_RULES, {}),
    f = {
      ...{ s: scale, bounds: { min: MAX, max: MAX }, edge: 1, edgeBudgetMs: 0, edgeMin: 0.3 },
      ...{ vsm: 1, vsmBudgetMs: 0, cpuMs: 0, rules },
    }
  Object.assign(g, { on: true, max: MAX, floor: FLOOR, last: LAST, rung, scale })
  h.ignore = 0
  for (const ms of times) recordFrame(h, f, ms, scale)
  Object.assign(g.reading, { at: scale, fresh: times.length })
  newestCosts(h, f, g.reading)
  const aimed = Object.assign(createAimReading(), { period, beside })
  aimGuard(g, aimed, 1)
  return g
}

/** `count` GPU times of `ms` swaying by `amplitude` ms frame to frame. */
const swayed = (ms: number, amplitude: number, count = 9) =>
  Array.from({ length: count }, (_, k) => ms + amplitude * Math.sin(k))

test("the boss's frame on a 216 Hz display: six refreshes, where seven were taken, and the rung above taken into the slot's spare", () => {
  // 22 ms swaying by 0.4 four sixteenths under the fraction, beside 4.5 ms of the device's own:
  // 26.9 ms with its sway, six refreshes' 27.78 — 36 images a second.
  const g = guardOf(swayed(22, 0.4), 4, HZ216, 4.5)
  assert.equal(g.aim, 6)
  // Seven refreshes' 32.41 ms less the 4.5 and two sways: room for 27.3 ms. Three sixteenths
  // down draw 25.8, two 29.9: the guard asks one rung up, taken once asked four seconds.
  const sway = g.target - g.room
  assert.ok(sway > 0.1 && sway < 0.4, `the sway ${sway}`)
  assert.ok(Math.abs(g.room - (7 * HZ216 - 4.5 - 2 * sway)) < 1e-9, `the room ${g.room}`)
  g.now = 0
  judgeGuard(g)
  assert.equal(g.rung, 4, 'asked, not yet taken')
  g.now = 4000
  judgeGuard(g)
  assert.equal(g.rung, 3, 'one sixteenth up')
})

test('an image whose largest rung holds 30 a second alone is shown at it: the slowest aim', () => {
  // 24.1 ms beside 7.15 at 120 Hz, two sixteenths down: 31.35 ms, four refreshes.
  const g = guardOf(swayed(24.1, 0), 2, HZ120, 7.15)
  assert.equal(g.aim, 4)
  assert.ok(Math.abs(g.target - (4 * HZ120 - 7.15 - 0.1)) < 1e-9, `the target ${g.target}`)
})

test('a hitch one image in eight is no sway: the bounds keep their place', () => {
  // 100 ms twice among nine times of 15: their high one 85 ms past the middle, read as an eighth
  // of it, 1.875 ms — the target 24.3 ms, the middle under it, no step.
  const times = [15, 15, 15, 100, 15, 15, 15, 15, 100],
    g = guardOf(times, 0, HZ120, 7.15)
  assert.ok(Math.abs(g.target - (4 * HZ120 - 7.15 - 15 / 8)) < 1e-9, `the target ${g.target}`)
  g.now = 0
  judgeGuard(g)
  assert.equal(g.rung, 0)
})
