// The proof of the suns' penumbra on a surface narrower than the cells it is gathered over (`penumbraCellsWgsl.ts`), held to the exact
// share at every place in their grid; run by a file for each size.
import test from 'node:test'
import assert from 'node:assert/strict'
import { maxOf, minOf } from '../../../../../../math/src/sequence/lists.ts'
import { litShare, penumbraOf } from './penumbra.fixture.ts'

const within = (v: number) => Math.max(0, Math.min(1, v))

// A cell held one surface, the first of two that cover it alike: the shadow on a strip of five pixels was soft or hard by its column.
export const stripProof = (radius: number) =>
  test(`a strip narrower than a cell, before a far ground, has its penumbra of ${radius} pixels wherever it falls among the cells`, () => {
    const size = 128
    const rows = [-0.5, -0.17, 0.17, 0.5].map((part) => 64 + Math.round(part * radius))
    for (const wide of [1, 2, 3, 5, 7]) {
      const drawn = Array.from({ length: 8 }, (_, k) => {
        const left = 56 + k
        const on = (x: number) => x >= left && x < left + wide
        const share = (x: number, y: number) => (on(x) ? within((y + 0.5 - 64) / 1.5 + 0.5) : 1)
        const { at } = penumbraOf({
          ...{ size, share, wall: (x: number) => (on(x) ? 10 : 40) },
          distance: (x, y) => (share(x, y) < 1 ? (radius * 20) / size / 0.1 : -1),
        })
        return rows.map((y) => 255 * at(left + (wide >> 1), y))
      })
      rows.forEach((y, i) => {
        const exact = 255 * litShare(y + 0.5 - 64, radius)
        const got = drawn.map((v) => v[i]!)
        const [least, most] = [minOf(got), maxOf(got)]
        const at = `${wide} wide, row ${y}: ${least} to ${most}, ${exact}`
        assert.ok(most - least < 6 && exact - least < 14 && most - exact < 14, at)
      })
    }
  })
