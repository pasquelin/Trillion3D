import test from 'node:test'
import assert from 'node:assert/strict'
import { refreshControl, simulate } from './scaleFit.fixture.ts'

const OTHER = 0.6,
  RUN = 600

// A fit a bound clamps goes exactly to the bound: from 0.504 the step to the floor is under the
// threshold, and the scale stayed there. A page whose floor holds a slower aim rises over it to
// that aim's target (`scaleAim.ts`, `scaleAim.test.ts`): the floor is where the floor cannot hold
// 30 images a second, past 30 ms at 120 Hz, 121 ms at full scale.
test('a page the floor cannot hold at 30 images a second ends exactly at the floor, whatever the cost it started from', () => {
  for (let g = 121; g <= 208; g++) {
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
