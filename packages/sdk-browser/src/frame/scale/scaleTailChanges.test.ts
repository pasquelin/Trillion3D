// The guard on its slowest frames (`scaleTail.ts`, `dynamicResolutionFasterCadence`) after a load that changes: it ends as a page
// opened on the new load, or as the setting off ends after the same loads: its own fit draws where no faster cadence holds. A scale a heavy moment lowered was never given back, half the pixels for the same cadence; a fixed part held
// past its load kept a cadence refused; each rule judged the cadence off the scale the last load left (#1663).
import test from 'node:test'
import assert from 'node:assert/strict'
import { mean } from '../../../../math/src/scalar/quantile.ts'
import { FRAME_MARGIN_MS } from '../framePaceLaw.ts'
import { HZ120, HZ60, simulate, steadyLoad } from './scaleFit.fixture.ts'
import { type Load, played } from './scaleLoads.fixture.ts'
import { FRACTION, guardedControl, guardRun, guardWindow } from './scaleTail.fixture.ts'

type Rules = Partial<ReturnType<typeof guardedControl>['rules']>

/** The controller with the setting `on` under `rules`, and what plays it `frames` images of a load. */
function guard(rules: Rules = {}, refresh = HZ120, seed = 1, on = true) {
  const control = guardedControl(),
    clock = { now: 0, frame: 0 }
  Object.assign(control.rules, { dynamicResolutionFasterCadence: on }, rules)
  return ([fixed, part]: Load, frames: number) => {
    const gpu = steadyLoad(fixed, part / FRACTION ** 2, 0.04, seed)
    return simulate(control, frames, { gpu, other: () => FRAME_MARGIN_MS }, clock, refresh)
  }
}

/** Where a run ends, over its last thousand images: the refreshes an image is shown and its scale. */
const ended = (run: ReturnType<typeof simulate>) => ({
  refreshes: mean(run.shown.map((n, i) => Math.max(n, run.cadences[i]!)).slice(-1000)),
  scale: mean(run.scales.slice(-1000)),
})

/** Loads whose tail is three hundredths at least from a budget: nearer, the noise tells which side they end on. */
const LOADS: Load[] = [
  [3.5, 3],
  [8, 16],
  [1, 16.5],
  [18, 0.5],
  [19.5, 2],
  [27, 3],
  [27, 6],
  [38, 8],
]

/** The loads that end elsewhere than on a page opened on them, `the load past > the load`, none more
 *  than a tenth of a refresh slower: their cadence
 *  is the slowest, and their scale the setting off's own fit, which tells one load from the next by its own means. */
const SETTINGS: [string, number, Rules, string[]][] = [
  ['as set by default', HZ120, {}, ['27 + 6 > 38 + 8']],
  [
    'at a wide headroom and threshold, 60 Hz',
    HZ60,
    { dynamicResolutionHeadroomPercent: 50, dynamicResolutionChangePercentThreshold: 10 },
    [
      '27 + 6 > 8 + 16',
      '8 + 16 > 18 + 0.5',
      '27 + 3 > 18 + 0.5',
      '27 + 6 > 18 + 0.5',
      '27 + 3 > 19.5 + 2',
      '27 + 6 > 19.5 + 2',
      '8 + 16 > 27 + 3',
      '19.5 + 2 > 27 + 3',
      '8 + 16 > 27 + 6',
      '1 + 16.5 > 27 + 6',
      '18 + 0.5 > 27 + 6',
      '19.5 + 2 > 27 + 6',
      '38 + 8 > 27 + 6',
      '27 + 6 > 38 + 8',
    ],
  ],
]
for (const [name, refresh, rules, elsewhere] of SETTINGS)
  test(`after any load, a load ends as a page opened on it, but the ones named, ${name}`, () => {
    // A scale is held from above while the budget holds it whole, and raised by the threshold at least toward 98 % of the budget:
    // it ends within the threshold and what those two hundredths are worth, 4 % of it.
    const near = Math.max(8, 4 + (rules.dynamicResolutionChangePercentThreshold ?? 0)) / 100,
      found: string[] = []
    for (const load of LOADS) {
      const fresh = ended(guard(rules, refresh)(load, 4000))
      for (const past of LOADS) {
        // A total a tenth apart at least: a load that costs as much is told from the last by a try alone (below).
        if (Math.abs((past[0] + past[1]) / (load[0] + load[1]) - 1) < 0.12) continue
        const play = guard(rules, refresh)
        play(past, 4000)
        const after = ended(play(load, 4000)),
          of = `${past.join(' + ')} > ${load.join(' + ')}`
        assert.ok(
          after.refreshes < fresh.refreshes + 0.1,
          `${of}: ${JSON.stringify({ fresh, after })}`,
        )
        const as =
          Math.abs(after.refreshes - fresh.refreshes) < 0.05 &&
          Math.abs(after.scale / fresh.scale - 1) <= near
        if (!as) found.push(of)
      }
    }
    assert.deepEqual(found, elsewhere)
  })

test('a load that costs as much but of pixels is shown at 60 images a second once a try is made, on every seed', () => {
  for (let seed = 1; seed <= 5; seed++) {
    const play = guard({ dynamicResolutionCadenceRetrySeconds: 10 }, HZ120, seed)
    play([18, 0.5], 3000)
    const { refreshes } = ended(play([2, 16.5], 9000))
    assert.ok(refreshes < 2.05, `seed ${seed}: ${refreshes}`)
  }
})

test('a try that fails gives its pixels back in one move', () => {
  const play = guard({ dynamicResolutionCadenceRetrySeconds: 10 })
  const { scales } = play([18, 0.5], 6000)
  let tries = 0
  for (let i = 1; i < scales.length; i++)
    if (scales[i]! > scales[i - 1]!) {
      tries++
      assert.equal(scales[i], FRACTION, `image ${i}: from ${scales[i - 1]}`)
    }
  assert.ok(tries >= 2, `${tries} tries`)
})

test('a load that grows never raises the scale', () => {
  for (const [fixed, part] of [
    [24, 8],
    [8, 16],
  ] as Load[])
    for (let seed = 1; seed <= 5; seed++) {
      const play = guard({}, HZ120, seed)
      const before = play([fixed, part], 4000).scales.at(-1)!,
        { scales } = play([fixed + 2, part], 2000)
      for (const s of scales)
        assert.ok(s <= before, `${fixed} + ${part} ms, seed ${seed}: ${s} from ${before}`)
    }
})

test('at a wide headroom, a faster cadence costs a quarter of the pixels at most', () => {
  for (const dynamicResolutionHeadroomPercent of [40, 50]) {
    const { scale } = played(
      { dynamicResolutionFasterCadence: true, dynamicResolutionHeadroomPercent },
      [15, 13.9],
    )
    assert.ok(scale ** 2 >= 0.74 * FRACTION ** 2, `${scale} of ${FRACTION}`)
  }
})

test('no rise of the scale is smaller than the change threshold, unless it reaches its bound or gives a try back', () => {
  // The guard's window alone: a rise of the setting off's own fit is no part of it.
  const w = guardWindow(),
    drawn = new Set<number>()
  w.rules.dynamicResolutionChangePercentThreshold = 20
  let small = 0
  for (const [fixed, part] of [...LOADS, ...LOADS.toReversed()]) {
    const { scales } = guardRun(w, steadyLoad(fixed, part / FRACTION ** 2, 0.04), 1500)
    for (let i = 1; i < scales.length; i++) {
      const last = scales[i - 1]!,
        s = scales[i]!
      drawn.add(last)
      if (s <= last || s >= 1.2 * last - 1e-9) continue
      small++
      assert.ok(s === FRACTION || drawn.has(s), `${last} to ${s}`)
    }
  }
  assert.ok(small > 0, 'rises to the bound, or of a try given back')
})
