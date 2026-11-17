// The automatic scale's cadence (`scaleAim.ts`) on the pace's own record: the scale fits the cap's
// interval at first; at its least, the cadence the pace holds there, never slower than 30 images a
// second; the pace's own faster cadence followed; a faster one for a small step of the scale only,
// judged on the cost measured after it, a failed step tried again at waits that double.
import test from 'node:test'
import assert from 'node:assert/strict'
import { DYNAMIC_RESOLUTION_RULES } from '../../../../sdk-core/src/contracts/dynamicResolutionOptions.ts'
import { resolveSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { createFramePace, paceCost, paceFrame } from '../framePace.ts'
import { SAMPLE_MS } from '../framePaceWindow.ts'
import { createDynamicResolution, recordFrame, refreshFraction } from './dynamicResolution.ts'
import { aimOf, aimScale, boundOf, createScaleAim, unpaced } from './scaleAim.ts'
import { HZ120, HZ60 } from './scaleFit.fixture.ts'

const AUTO = { auto: true, min: 0.5, max: 1 }

/** A pace holding `spacing` refreshes since `changedAt` ms, its costs read `gpu` ms of GPU time on
 *  average and `high` read high, behind `cpu` ms of script. */
function paceAt(spacing: number, gpu = 10, high = gpu, cpu = 2, changedAt = 0) {
  const pace = createFramePace()
  Object.assign(pace, { spacing, changedAt })
  Object.assign(pace.reading, { work: gpu, gpuMean: gpu, gpu: high, cpuMean: cpu, cpu })
  pace.costs.count = 3
  return pace
}

test('at first the scale fits the cap’s interval alone, the pace at every refresh, and holds the pace to it while it can go down', () => {
  const aim = createScaleAim()
  assert.equal(aimOf(aim, 1), 1)
  assert.equal(unpaced(aim, AUTO, 0.8, 1), true, 'room to go down')
  assert.equal(unpaced(aim, AUTO, 0.5, 1), false, 'at its least: paced')
  assert.equal(unpaced(aim, { ...AUTO, auto: false }, 0.8, 1), false, 'a fixed scale')
  assert.equal(boundOf(aim, AUTO, 0.8, 1), 1)
  assert.equal(boundOf(aim, AUTO, 0.5, 1), Infinity, 'at its least the pace decides')
  assert.equal(boundOf(aim, { ...AUTO, auto: false }, 0.8, 1), Infinity)
  // Under a cap of 30 a second at 120 Hz: four refreshes.
  assert.equal(boundOf(aim, AUTO, 0.8, 4), 4)
})

test('at its least the scale takes the cadence the pace holds there, never slower than 30 images a second', () => {
  for (const [period, held, aimed] of [
    [HZ120, 3, 3],
    [HZ120, 6, 4],
    [HZ60, 3, 2],
  ] as const) {
    const aim = createScaleAim()
    aimScale(aim, paceAt(held), AUTO, 1, 0.5, 30, period, 1, 5000)
    assert.equal(aim.aim, aimed, `${held} refreshes at ${Math.round(1000 / period)} Hz`)
    // Risen above its least, the scale holds the pace to that cadence: a frame that costs more
    // lowers the scale first.
    assert.equal(boundOf(aim, AUTO, 0.6, 1), aimed)
    assert.equal(unpaced(aim, AUTO, 0.6, 1), false)
  }
  // With room to go down, the pace's slower frames move no aim: the scale goes down first.
  const room = createScaleAim()
  aimScale(room, paceAt(3), AUTO, 1, 0.7, 30, HZ120, 1, 5000)
  assert.equal(room.aim, 1)
})

test('a faster cadence the pace holds on its own is followed, never past the cap', () => {
  const aim = createScaleAim()
  aimScale(aim, paceAt(3), AUTO, 1, 0.5, 30, HZ120, 1, 5000)
  aimScale(aim, paceAt(2), AUTO, 1, 0.7, 15, HZ120, 1, 5100)
  assert.equal(aim.aim, 2)
  aimScale(aim, paceAt(1), AUTO, 1, 0.7, 7, HZ120, 2, 5200)
  assert.equal(aim.aim, 2, 'a cap of two refreshes')
})

/** An aim of two refreshes at 120 Hz, the scale at its most, the pace holding two since 0 ms. */
function atTwo() {
  const aim = createScaleAim()
  aimScale(aim, paceAt(3), AUTO, 1, 0.5, 30, HZ120, 1, 0)
  aimScale(aim, paceAt(2), AUTO, 1, 0.8, 15, HZ120, 1, 100)
  assert.equal(aim.aim, 2)
  return aim
}

test('a faster cadence is taken for a small step of the scale only: 9 ms at full scale at 120 Hz steps to every refresh, 12 ms does not', () => {
  // 9 ms with a quarter of the pixels less, 6.75, and the 1 ms margin fit a refresh (8.33 ms);
  // 12 ms would ask 37 % of them.
  const nine = atTwo()
  aimScale(nine, paceAt(2, 9, 9.2), AUTO, 1, 1, 9, HZ120, 1, SAMPLE_MS + 100)
  assert.equal(nine.aim, 1)
  assert.equal(nine.before, 2)
  assert.ok(Math.abs(nine.floor - Math.sqrt(0.75)) < 1e-12, `${nine.floor}`)
  assert.equal(boundOf(nine, AUTO, 0.9, 1), 2, 'the pace held to the cadence the step left')
  const twelve = atTwo()
  aimScale(twelve, paceAt(2, 12, 12.2), AUTO, 1, 1, 12, HZ120, 1, SAMPLE_MS + 100)
  assert.equal(twelve.aim, 2)
  // Below its most, or the pace's cadence held less than a window: no step.
  const below = atTwo()
  aimScale(below, paceAt(2, 9, 9.2), AUTO, 1, 0.95, 9, HZ120, 1, SAMPLE_MS + 100)
  assert.equal(below.aim, 2)
  const fresh = atTwo()
  aimScale(fresh, paceAt(2, 9, 9.2, 2, 500), AUTO, 1, 1, 9, HZ120, 1, SAMPLE_MS + 100)
  assert.equal(fresh.aim, 2)
})

test('a step is judged on the cost measured a window after it: held where it fits the aim with the margin, else the aim back and no step for a window, then two', () => {
  const held = atTwo()
  aimScale(held, paceAt(2, 9, 9.2), AUTO, 1, 1, 9, HZ120, 1, 3000)
  aimScale(held, paceAt(1), AUTO, 1, 0.9, 7.2, HZ120, 1, 3000 + SAMPLE_MS / 2)
  assert.equal(held.before, 2, 'judged a window on')
  aimScale(held, paceAt(1), AUTO, 1, 0.9, 7.2, HZ120, 1, 3000 + SAMPLE_MS)
  assert.equal(held.aim, 1)
  assert.equal(held.before, 0)
  assert.equal(held.floor, 0, 'its floor lifted')
  const failed = atTwo()
  aimScale(failed, paceAt(2, 9, 9.2), AUTO, 1, 1, 9, HZ120, 1, 3000)
  aimScale(failed, paceAt(2), AUTO, 1, 0.87, 8, HZ120, 1, 3000 + SAMPLE_MS)
  assert.equal(failed.aim, 2, 'the aim back')
  assert.equal(failed.retryAt, 3000 + 2 * SAMPLE_MS)
  // Tried again past its wait, failed again: twice the wait.
  aimScale(failed, paceAt(2, 9, 9.2), AUTO, 1, 1, 9, HZ120, 1, 3000 + 2 * SAMPLE_MS - 1)
  assert.equal(failed.aim, 2, 'not before its wait')
  const again = 3000 + 2 * SAMPLE_MS
  aimScale(failed, paceAt(2, 9, 9.2), AUTO, 1, 1, 9, HZ120, 1, again)
  assert.equal(failed.aim, 1)
  aimScale(failed, paceAt(2), AUTO, 1, 0.87, 8, HZ120, 1, again + SAMPLE_MS)
  assert.equal(failed.retryAt, again + 3 * SAMPLE_MS)
})

test('a pace held to the automatic scale’s aim takes no slower cadence while the scale can go down: 22 ms at 120 Hz held at two refreshes', () => {
  // 22 ms and the margin ask three refreshes; the scale, still able to go down, holds the pace at
  // two (`FramePace.bound`) and lowers the cost first.
  const pace = createFramePace()
  pace.bound = 2
  let now = 0
  for (let frame = 0; now < 3000; frame++) {
    const spans = pace.interval,
      gap = (spans + (frame < 4 ? 1 : 0)) * HZ120
    now += gap
    paceCost(pace, now, 22, 0)
    paceFrame(pace, now, gap, HZ120, spans)
    assert.ok(pace.spacing <= 2, `${pace.spacing} refreshes at ${Math.round(now)} ms`)
  }
  assert.equal(pace.spacing, 2)
})

test('a step’s floor holds the dynamic resolution: the scale goes no lower than the step allows, however far its cost asks', () => {
  // Two images of 20 ms at full scale over a refresh's budget: the heuristic would go to √(7.5 / 20),
  // 0.61; the step allows a quarter of the pixels, √0.75.
  const h = createDynamicResolution(),
    f = {
      ...{ s: 1, bounds: { min: 0.5, max: 1 }, floor: Math.sqrt(0.75), edge: 1, edgeMin: 0.3 },
      ...{ edgeBudgetMs: 0, pagedShadow: 1, pagedShadowBudgetMs: 0, cpuMs: 0 },
      rules: resolveSettings(DYNAMIC_RESOLUTION_RULES, {}),
    }
  Object.assign(h, { budgetMs: HZ120, ignore: 0, framesSinceChange: 8 })
  for (const ms of [20, 20]) recordFrame(h, f, ms, 1)
  refreshFraction(h, f)
  assert.equal(f.s, Math.sqrt(0.75))
})
