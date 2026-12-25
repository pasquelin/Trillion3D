// The guard on its slowest frames (`scaleTail.ts`, `dynamicResolutionFasterCadence`) over a grid of steady loads, beside the guard it
// replaces, at the default settings: no fewer pixels at the same cadence on any of them, and no hunt. Near its budget by a part no
// scale shortens, a load was held at the scale's floor for the 60 images a second its full scale showed (#1663); with no headroom, or
// a wide change threshold, a steady one changed its scale tens of times a minute, and each change drops the view probes' history.
import test from 'node:test'
import assert from 'node:assert/strict'
import { HZ120, HZ60 } from './scaleFit.fixture.ts'
import { played, type Load } from './scaleLoads.fixture.ts'

const FIXED = [0, 4, 7, 10, 13, 14.5, 16, 20, 24, 31, 34]
const loads = (fixed: number[]) =>
  fixed.flatMap((f) => [0.5, 3, 8, 16].map((part): Load => [f, part]))
const on = { dynamicResolutionFasterCadence: true }

test('over a grid of steady loads at the default settings, the setting shows as many pixels at the same cadence, or a faster one, without a hunt', () => {
  for (const refresh of [HZ120, HZ60])
    for (const load of loads(FIXED)) {
      const before = played({}, load, { refresh }),
        guard = played(on, load, { refresh })
      const of = `${(1000 / refresh).toFixed()} Hz, ${load.join(' + ')} ms: ${JSON.stringify({ before, guard })}`
      assert.ok(guard.refreshes <= before.refreshes * 1.02, `a cadence within 2 %: ${of}`)
      const faster = guard.refreshes < before.refreshes - 0.004
      assert.ok(faster || guard.scale >= before.scale - 0.005, `no fewer pixels for nothing: ${of}`)
      assert.ok(guard.changes <= 4, `no hunt: ${of}`)
    }
})

test('with no headroom, a wide one or a wide change threshold, a steady load once settled changes its scale by one try at most in 6 000 images, and the setting off’s own fit', () => {
  for (const rules of [
    { dynamicResolutionHeadroomPercent: 0 },
    { dynamicResolutionHeadroomPercent: 40 },
    { dynamicResolutionChangePercentThreshold: 20 },
  ])
    for (const load of loads([0, 7, 14.5, 24])) {
      const { changes } = played({ ...on, ...rules }, load, { settled: 6000 })
      if (changes <= 3) continue
      // A try is made ever less often: one falls here, a scale to fit, the least one, the one given back.
      const off = played(rules, load, { settled: 6000 })
      assert.ok(
        changes <= off.changes + 3,
        `${changes} for ${off.changes}, ${JSON.stringify(rules)}, ${load.join(' + ')} ms`,
      )
    }
})
