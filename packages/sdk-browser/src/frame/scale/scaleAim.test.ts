// The automatic scale's cadence (`scaleAim.ts`) on the pace's own record: the scale fits the cap's
// interval at first; at its least, the cadence the pace holds there, never slower than 30 images a
// second; the pace's own faster cadence followed; a faster one for a small step of the scale only,
// judged on the costs measured after it, a failed step not tried again while its cost holds.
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
    aimScale(aim, paceAt(held), AUTO, 0.5, 30, period, 1, 5000)
    assert.equal(aim.aim, aimed, `${held} refreshes at ${Math.round(1000 / period)} Hz`)
    // Risen above its least, the scale holds the pace to that cadence: a frame that costs more
    // lowers the scale first.
    assert.equal(boundOf(aim, AUTO, 0.6, 1), aimed)
    assert.equal(unpaced(aim, AUTO, 0.6, 1), false)
  }
  // With room to go down, the pace's slower frames move no aim: the scale goes down first.
  const room = createScaleAim()
  aimScale(room, paceAt(3), AUTO, 0.7, 30, HZ120, 1, 5000)
  assert.equal(room.aim, 1)
})

test('a faster cadence the pace holds on its own is followed, never past the cap', () => {
  const aim = createScaleAim()
  aimScale(aim, paceAt(3), AUTO, 0.5, 30, HZ120, 1, 5000)
  aimScale(aim, paceAt(2), AUTO, 0.7, 15, HZ120, 1, 5100)
  assert.equal(aim.aim, 2)
  aimScale(aim, paceAt(1), AUTO, 0.7, 7, HZ120, 2, 5200)
  assert.equal(aim.aim, 2, 'a cap of two refreshes')
})

/** An aim of two refreshes at 120 Hz, the scale at its most, the pace holding two since 0 ms. */
function atTwo() {
  const aim = createScaleAim()
  aimScale(aim, paceAt(3), AUTO, 0.5, 30, HZ120, 1, 0)
  aimScale(aim, paceAt(2), AUTO, 0.8, 15, HZ120, 1, 100)
  assert.equal(aim.aim, 2)
  return aim
}

/** A GPU time of `gpu` ms at scale `s` read at `at` ms, the pace at two refreshes just then — no
 *  step: a time the step to come measures from (`scaleAim.ts` `keepTime`). */
const keptAt = (aim: ReturnType<typeof createScaleAim>, s: number, gpu: number, at: number) =>
  aimScale(aim, paceAt(2, gpu, gpu, 2, at), AUTO, s, gpu, HZ120, 1, at)

test('a faster cadence is taken for a small step of the scale only: 9 ms at full scale at 120 Hz steps to every refresh, 12 ms does not', () => {
  // 9 ms with a quarter of the pixels less, 6.75, and the 1 ms margin fit a refresh (8.33 ms);
  // 12 ms would ask 37 % of them.
  const nine = atTwo()
  keptAt(nine, 1, 9, 1100)
  aimScale(nine, paceAt(2, 9, 9.2), AUTO, 1, 9, HZ120, 1, SAMPLE_MS + 100)
  assert.equal(nine.aim, 1)
  assert.equal(nine.before, 2)
  assert.ok(Math.abs(nine.floor - Math.sqrt(0.75)) < 1e-12, `${nine.floor}`)
  assert.equal(boundOf(nine, AUTO, 0.9, 1), 2, 'the pace held to the cadence the step left')
  const twelve = atTwo()
  keptAt(twelve, 1, 12, 1100)
  aimScale(twelve, paceAt(2, 12, 12.2), AUTO, 1, 12, HZ120, 1, SAMPLE_MS + 100)
  assert.equal(twelve.aim, 2)
  // Below its most, from the scale the fit holds, as a fresh start would; the pace's cadence held
  // less than a window: no step.
  const below = atTwo()
  keptAt(below, 0.95, 9, 1100)
  aimScale(below, paceAt(2, 9, 9.2), AUTO, 0.95, 9, HZ120, 1, SAMPLE_MS + 100)
  assert.equal(below.aim, 1)
  assert.ok(Math.abs(below.floor - 0.95 * Math.sqrt(0.75)) < 1e-12, `${below.floor}`)
  const fresh = atTwo()
  aimScale(fresh, paceAt(2, 9, 9.2, 2, 500), AUTO, 1, 9, HZ120, 1, SAMPLE_MS + 100)
  assert.equal(fresh.aim, 2)
})

test('a step is judged on the GPU times of its window’s second half: held where their mean fits the aim’s budget, else the aim back, and not tried again before the cost model changes', () => {
  const held = atTwo()
  keptAt(held, 1, 9, 2000)
  aimScale(held, paceAt(2, 9, 9.2), AUTO, 1, 9, HZ120, 1, 3000)
  aimScale(held, paceAt(1), AUTO, 0.9, 7.2, HZ120, 1, 3000 + SAMPLE_MS / 2)
  assert.equal(held.before, 2, 'judged a window on')
  aimScale(held, paceAt(1), AUTO, 0.9, 7.2, HZ120, 1, 3000 + SAMPLE_MS)
  assert.equal(held.aim, 1)
  assert.equal(held.before, 0)
  assert.equal(held.floor, 0, 'its floor lifted')
  // Two images over a refresh, then a light one: the window's mean, 8.4 ms, is over the 8.33 a
  // refresh gives — one light image passes no step.
  const failed = atTwo()
  keptAt(failed, 1, 9, 2000)
  aimScale(failed, paceAt(2, 9, 9.2), AUTO, 1, 9, HZ120, 1, 3000)
  aimScale(failed, paceAt(1), AUTO, 0.87, 9.6, HZ120, 1, 3000 + SAMPLE_MS / 2)
  aimScale(failed, paceAt(1), AUTO, 0.87, 9.6, HZ120, 1, 3000 + SAMPLE_MS - 1)
  aimScale(failed, paceAt(1), AUTO, 0.87, 6, HZ120, 1, 3000 + SAMPLE_MS)
  assert.equal(failed.aim, 2, 'the aim back')
  assert.equal(failed.before, 0)
  // The step measured the cost at two scales, 9 ms at full scale and 8.4 at 0.87 of it, and taught
  // the model where it knew none (`learnStep`): 2.47 ms per pixel, 6.53 fixed.
  assert.ok(failed.cost.split, 'a split learnt')
  assert.ok(
    Math.abs(failed.cost.pixelMs - 0.6 / (1 - 0.87 * 0.87)) < 1e-9,
    `${failed.cost.pixelMs}`,
  )
  // A model that refuses the step, held since: however long the cost holds, the step is not tried
  // again; no timer opens it.
  Object.assign(failed.cost, { fixedMs: 7.4, pixelMs: 1.8 })
  for (const at of [3, 10, 100].map((windows) => 3000 + windows * SAMPLE_MS)) {
    aimScale(failed, paceAt(2, 9.2, 9.4), AUTO, 1, 9.2, HZ120, 1, at)
    assert.equal(failed.aim, 2, `${at} ms`)
  }
  // The cost changes (`CostModel.changes`), its model now saying the faster cadence's scale is
  // within the bounds: tried again.
  Object.assign(failed.cost, { fixedMs: 3, pixelMs: 4.5, changes: failed.cost.changes + 1 })
  const changed = 3000 + 101 * SAMPLE_MS
  keptAt(failed, 1, 7.5, changed - SAMPLE_MS / 2)
  aimScale(failed, paceAt(2, 7.5, 7.6), AUTO, 1, 7.5, HZ120, 1, changed)
  assert.equal(failed.aim, 1)
})

test('on a cost model with a fixed part: no scale meeting the aim, the aim is the cadence the least is shown at; a faster cadence of the pace the model refuses is not followed', () => {
  // 15.6 ms fixed and 5.2 per pixel at 120 Hz: the least, 16.9 ms, meets no target of one or two
  // refreshes; with the margin it is shown at three.
  const aim = createScaleAim()
  Object.assign(aim.cost, { fixedMs: 15.6, pixelMs: 5.2 })
  aimScale(aim, paceAt(1), AUTO, 1, 20.8, HZ120, 1, 5000)
  assert.equal(aim.aim, 3, 'before the scale went down')
  // The pace at two refreshes, as a step judged failed leaves it: the scale a step under its most,
  // 19.5 ms, meets no target of two. The aim holds.
  aimScale(aim, paceAt(2), AUTO, 1, 20.8, HZ120, 1, 5100)
  assert.equal(aim.aim, 3)
  // No fixed part: the scale goes to its least first, as before any model.
  const none = createScaleAim()
  Object.assign(none.cost, { fixedMs: 0, pixelMs: 30 })
  aimScale(none, paceAt(3), AUTO, 0.7, 14.7, HZ120, 1, 5000)
  assert.equal(none.aim, 1)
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

// Before the cure (#1664): the step measured from the pace's reading, a trimmed mean, paired with
// the scale at the step's start whatever the scales its times were drawn at, counted as the pace's
// costs; and the aim read its split's fixed part up to four errors over it, past the lower mean time
// the step measured — the cadence eaten by a fixed part no frame showed.
test('a failed step measures from the GPU times before it at the scales they were drawn at, and its fixed part is never read over the lower mean it measured', () => {
  const failed = atTwo()
  failed.cost.noiseMs = 1
  // The window before the step: 9.5 ms at full scale, then 8.6 at 0.9 — the step begins there.
  aimScale(failed, paceAt(2, 9), AUTO, 1, 9.5, HZ120, 1, 1500)
  aimScale(failed, paceAt(2, 9), AUTO, 0.9, 8.6, HZ120, 1, 2500)
  assert.equal(failed.before, 2, 'a step')
  // Its window's second half at 0.8: 8.4 ms on average, over the 8.33 a refresh gives.
  for (const [at, ms] of [
    [SAMPLE_MS / 2, 9.6],
    [SAMPLE_MS - 1, 9.6],
    [SAMPLE_MS, 6],
  ])
    aimScale(failed, paceAt(1), AUTO, 0.8, ms, HZ120, 1, 2500 + at)
  assert.equal(failed.aim, 2, 'the aim back')
  // From 9.05 ms at 0.905 of the squared scale to 8.4 at 0.64.
  const pixel = (9.05 - 8.4) / (0.905 - 0.64)
  assert.ok(Math.abs(failed.cost.pixelMs - pixel) < 1e-9, `${failed.cost.pixelMs}`)
  assert.ok(Math.abs(failed.cost.fixedMs - (9.05 - pixel * 0.905)) < 1e-9, `${failed.cost.fixedMs}`)
  assert.equal(failed.cost.fixedMostMs, 8.4)
  // Four of its errors over it, 17 ms, would eat the two refreshes' 14.7 kept free of the noise;
  // the 8.4 measured does not.
  assert.ok(failed.cost.fixedMs + 4 * failed.cost.fixedErrorMs > 2 * HZ120 - 2)
  aimScale(failed, paceAt(2, 9), AUTO, 1, 9, HZ120, 1, 2500 + SAMPLE_MS + 100)
  assert.equal(failed.aim, 2, 'the cadence kept')
})

// Before the cure (#1664): the times kept before a step were read whatever they spanned — after
// frames the scale did not steer for 2 s or more, a step began from the one time read since.
test('steered images resume after a gap of more than a window, the pace held: no step from one time — the step waits for half a window of them', () => {
  const aim = atTwo()
  keptAt(aim, 1, 9, 1100)
  aimScale(aim, paceAt(2, 9, 9.2), AUTO, 1, 9, HZ120, 1, 5000)
  assert.equal(aim.before, 0, 'no step from the one time')
  assert.equal(aim.aim, 2)
  for (let at = 5100; at < 6000; at += 100)
    aimScale(aim, paceAt(2, 9, 9.2), AUTO, 1, 9, HZ120, 1, at)
  assert.equal(aim.before, 0, 'none within the half')
  aimScale(aim, paceAt(2, 9, 9.2), AUTO, 1, 9, HZ120, 1, 6000)
  assert.equal(aim.before, 2, 'a step once half a window of times is kept')
  assert.equal(aim.fromN, 11)
})

test('a load that changed (`CostModel.changes`) forgets the times kept before a step: none from the load before', () => {
  const aim = atTwo()
  keptAt(aim, 1, 9, 1100)
  aim.cost.changes++
  aimScale(aim, paceAt(2, 9, 9.2), AUTO, 1, 9, HZ120, 1, 2100)
  assert.equal(aim.before, 0, 'no step from the load before')
  keptAt(aim, 1, 9, 2500)
  aimScale(aim, paceAt(2, 9, 9.2), AUTO, 1, 9, HZ120, 1, 3100)
  assert.equal(aim.before, 2)
  assert.equal(aim.fromN, 3)
})
