// A copy of a model's instances gives its placement's record its random number and its fade
// (`PLACEMENT_INFO.at.random`, `fadeStart`, `fadeScale`), the reference's `PerInstanceRandom` and
// `InstancingFadeOutParams`: the start and one over the distance the fade runs, both at the view's
// distance scale; a placement of no copy carries zeros, and the decode copies them into the drawn
// cluster's record (`PageInfo.random`, `PageInfo.fade`, two half floats).
import test from 'node:test'
import assert from 'node:assert/strict'
import { placementWords } from './placementInfo.fixture.ts'
import { createPlacementRows, seatInstanceData } from '../../placement/rows/rows.ts'
import { fromHalf, toHalf } from '../../../../math/src/float/half.ts'

/** Three placements: the first of no row, the second a copy faded from 40 to 60 m drawing 0.25,
 *  the third a copy of no fade drawing 0.75. */
function copies() {
  const rows = createPlacementRows(4)
  seatInstanceData(rows, 1, 0.25, 40, 60)
  seatInstanceData(rows, 2, 0.75, 0, 0)
  return [undefined, { rows, index: 1 }, { rows, index: 2 }]
}

test('a copy carries its random number and its fade at the view scale; any other placement none', () => {
  const placed = copies(),
    none = [undefined, undefined, undefined]
  const words = (word: 'random' | 'fadeStart' | 'fadeScale', scale = 1) => [
    ...new Float32Array(new Uint32Array(placementWords(none, word, placed, scale)).buffer),
  ]
  assert.deepEqual(words('random'), [0, 0.25, 0.75])
  assert.deepEqual(words('fadeStart'), [0, 40, 0])
  assert.deepEqual(words('fadeScale'), [0, Math.fround(1 / 20), 0], 'one over the 20 m it runs')
  // At half the view distance, the fade starts at 20 m and runs 10 m.
  assert.deepEqual(words('fadeStart', 0.5), [0, 20, 0])
  assert.deepEqual(words('fadeScale', 0.5), [0, Math.fround(1 / 10), 0])
})

test('a fade whose end lies at its start drops at once, one with no end fades nothing', () => {
  const rows = createPlacementRows(2)
  seatInstanceData(rows, 0, 0.5, 30, 30)
  seatInstanceData(rows, 1, 0.5, 30, 0)
  const placed = [
    { rows, index: 0 },
    { rows, index: 1 },
  ]
  const scales = new Float32Array(
    new Uint32Array(placementWords([undefined, undefined], 'fadeScale', placed)).buffer,
  )
  assert.deepEqual([...scales], [1, 0], 'the reference gives 1 for an end at its start, 0 for none')
})

test('the half floats the decode packs keep a fade within a part in two thousand', () => {
  for (const value of [0.05, 1 / 20, 40, 1500, 20_000]) {
    const back = fromHalf(toHalf(value))
    assert.ok(Math.abs(back - value) <= value / 2048, `${value} read back as ${back}`)
  }
})
