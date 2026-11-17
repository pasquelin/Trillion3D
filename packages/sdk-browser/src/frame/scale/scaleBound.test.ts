import test from 'node:test'
import assert from 'node:assert/strict'
import { refreshControl, simulate } from './scaleFit.fixture.ts'

const OTHER = 0.6,
  RUN = 600

// A fit a bound clamps goes exactly to the bound: from 0.504 the step to the floor is under the
// threshold, and the scale stayed there. Over budget at the floor is over the slowest cadence's: at
// its least the scale takes the cadence the pace holds there, never slower than 30 images a second,
// and rises to fill it (`scaleAim.ts`) — four refreshes at 120 Hz, 30 ms of GPU time with the
// heuristic's tenth of headroom. A page whose floor costs more, `g / 4` over 30 ms, ends at the
// floor; from 118 ms on its fit, 0.504 at most, is that step under the threshold.
test('a page whose floor fits no cadence of 30 images a second ends exactly at the floor, whatever the cost it started from', () => {
  for (let g = 118; g <= 240; g++) {
    const control = refreshControl('auto'),
      { scales } = simulate(control, RUN, { gpu: (s) => g * s * s, other: () => OTHER })
    assert.equal(control.wanted(), 0.5, `${g} ms at full scale`)
    assert.equal(scales.at(-1), 0.5)
  }
})

test('a page under budget ends exactly at the maximum', () => {
  for (const g of [1, 2, 3, 4]) {
    const control = refreshControl('auto')
    simulate(control, RUN, { gpu: (s) => g * s * s, other: () => OTHER })
    assert.equal(control.wanted(), 1, `${g} ms at full scale`)
  }
})
