// The guard on its slowest frames (`scaleTail.ts`, `dynamicResolutionFasterCadence`) over a grid of steady loads, beside the guard it
// replaces: it never shows fewer pixels at the same cadence, and never hunts. Near its budget by a part no scale shortens, a load was
// held at the scale's floor for the 60 images a second its full scale showed (#1663); with no headroom, or a wide change threshold, a
// steady one changed its scale tens of times a minute, and each change drops the view probes' history.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mulberry32 } from '../../../../math/src/sequence/random.ts'
import { mean } from '../../../../math/src/scalar/quantile.ts'
import { FRAME_MARGIN_MS } from '../framePaceLaw.ts'
import { HZ120, HZ60, simulate } from './scaleFit.fixture.ts'
import { FRACTION, guardedControl } from './scaleTail.fixture.ts'

/** A load of `fixed` ms and `part` ms a frame at the engine's fraction, up to 4 % of noise, on the guard under `rules`, for twice
 *  `settled` frames: past the first half, the refreshes an image is shown, its mean scale and the changes of the scale. */
function steady(
  rules: Partial<ReturnType<typeof guardedControl>['rules']>,
  [fixed, part]: readonly [number, number],
  settled: number,
  refresh = HZ120,
) {
  const control = guardedControl(),
    random = mulberry32(1663)
  Object.assign(control.rules, rules)
  const gpu = (s: number) => (fixed + part * (s / FRACTION) ** 2) * (0.96 + 0.08 * random())
  // The frame's margin is time the display needs beside the GPU's: a frame over it is a frame late.
  const device = { gpu, other: () => FRAME_MARGIN_MS }
  const run = simulate(control, 2 * settled, device, undefined, refresh)
  const scales = run.scales.slice(settled),
    refreshes = run.shown.map((n, i) => Math.max(n, run.cadences[i]!)).slice(settled)
  return {
    refreshes: mean(refreshes),
    scale: mean(scales),
    changes: scales.filter((s, i) => i > 0 && s !== scales[i - 1]).length,
  }
}

const FIXED = [0, 4, 7, 10, 13, 14.5, 16, 20, 24, 31, 34]
const loads = (fixed: number[]) =>
  fixed.flatMap((f) => [0.5, 3, 8, 16].map((part) => [f, part] as const))
const on = { dynamicResolutionFasterCadence: true }

test('on a steady load the setting never shows fewer pixels at the same cadence, nor a slower one, nor hunts', () => {
  for (const refresh of [HZ120, HZ60])
    for (const load of loads(FIXED)) {
      const before = steady({}, load, 1500, refresh),
        guard = steady(on, load, 1500, refresh)
      const of = `${(1000 / refresh).toFixed()} Hz, ${load.join(' + ')} ms: ${JSON.stringify({ before, guard })}`
      assert.ok(guard.refreshes <= before.refreshes * 1.02, `no slower: ${of}`)
      const faster = guard.refreshes < before.refreshes - 0.004
      assert.ok(faster || guard.scale >= before.scale - 0.005, `no fewer pixels for nothing: ${of}`)
      assert.ok(guard.changes <= 4, `no hunt: ${of}`)
    }
})

test('with no headroom, a wide one or a wide change threshold, a steady load changes its scale no more once settled', () => {
  for (const rules of [
    { dynamicResolutionHeadroomPercent: 0 },
    { dynamicResolutionHeadroomPercent: 40 },
    { dynamicResolutionChangePercentThreshold: 20 },
  ])
    for (const load of loads([0, 7, 14.5, 24])) {
      const { changes } = steady({ ...on, ...rules }, load, 6000)
      assert.equal(changes, 0, `${JSON.stringify(rules)}, ${load.join(' + ')} ms`)
    }
})
