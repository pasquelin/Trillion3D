// How many depths of the scene's copy a pixel of thin water reads: the bent ray's cost, bounded over calm water, waves, a rough bed and the edge of an
// object standing in it (#1743). The volume is the shipped one (`waterRefraction.fixture.ts`), at the settings of the quality `max`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { seen, type Shot } from './waterRefraction.fixture.ts'

const VIEW = [960, 540] as const
/** Low over the water, as a person on its bank. */
const BANK: Shot = { depth: 0.4, eye: 1.6, pitch: 21.8, display: VIEW }
const WAVE = { lean: 4, turn: 120 }
const POLE = { x: 0.4, z: -1.5, lean: 0, half: 0.06, top: 2, deep: 0.06 }

/** The reads of the pixels every `across` columns and `down` rows, from the column `from` to `to`: their mean and their most. */
function reads(shot: Shot, across = 120, down = 80, from = 20, to: number = VIEW[0]) {
  let [sum, most, count] = [0, 0, 0]
  for (let y = 100; y < VIEW[1]; y += down)
    for (let x = from; x < to; x += across) {
      const got = seen({ ...shot, at: [(x + 0.5) / VIEW[0], (y + 0.5) / VIEW[1]] }).reads
      sum += got
      most = Math.max(most, got)
      count++
    }
  return { mean: sum / count, most }
}

for (const [how, shot, mean, most] of [
  ['calm water', {}, 5.1, 13],
  ['deep calm water', { depth: 2 }, 7.5, 14],
  ['waves', WAVE, 4.8, 13],
  ['waves over deep water', { ...WAVE, depth: 2 }, 7, 14],
  ['a rough bed', { rough: 0.09 }, 7.6, 20],
] as const)
  test(`a pixel of ${how} reads the depth ${mean} times on the mean, ${most} at the most`, () => {
    const got = reads({ ...BANK, ...shot })
    assert.ok(got.mean <= mean, `${got.mean} reads a pixel`)
    assert.ok(got.most <= most, `${got.most} reads for one pixel`)
  })

test('a pixel beside an object standing in the water reads the depth 6 times on the mean, 21 at the most', () => {
  const got = reads({ ...BANK, depth: 0.5, pole: POLE }, 10, 24, 500, 600)
  assert.ok(got.mean <= 6, `${got.mean} reads a pixel`)
  assert.ok(got.most <= 21, `${got.most} reads for one pixel`)
})
