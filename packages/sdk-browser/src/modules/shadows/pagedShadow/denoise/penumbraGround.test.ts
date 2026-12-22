// The suns' penumbra where the disk is a long and narrow ellipse in the screen (`penumbraWgsl.ts`), as over a ground seen from low, and on
// a surface narrower than the cells it is gathered over (`penumbraCellsWgsl.ts`): each held to the exact share, and to the error of the
// taps the cells replaced.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Vec3 } from '../../../../../../math/src/vector/vectorTuple.ts'
import { dotVector3 } from '../../../../../../math/src/vector/vector.ts'
import { maxOf, minOf } from '../../../../../../math/src/sequence/lists.ts'
import { litShare, mean, penumbraOf } from './penumbra.fixture.ts'

const within = (v: number) => Math.max(0, Math.min(1, v))

/** A ground of slope `lean` under a sun that faces it, in a view of `size` pixels, its point at the middle of row `row` ten away, and a
 *  shadow from that row down, `rows` rows deep: its penumbra is `major` pixels long at that point. */
function ground(size: number, lean: number, row: number, major: number, rows: number) {
  const normal: Vec3 = [0, Math.cos(lean), Math.sin(lean)]
  const ray = (x: number, y: number): Vec3 => [
    ((x + 0.5) * 2) / size - 1,
    1 - ((y + 0.5) * 2) / size,
    -1,
  ]
  const middle = size / 2
  const from = 10 * dotVector3(ray(middle, row), normal)
  // Past the horizon, a wall out of reach.
  const wall = (x: number, y: number) => {
    const z = from / dotVector3(ray(x, y), normal)
    return z > 0 && z < 1e4 ? z : 1e4
  }
  const toward: Vec3 = [0, -Math.sin(lean), Math.cos(lean)]
  const nearer = (y: number) => dotVector3(ray(middle, y), toward) * wall(middle, y)
  const [edge, pixel] = [nearer(row), 20 / size]
  const deep = Math.abs(nearer(row + 1) - edge)
  const radius = major * pixel
  const lit = (at: number, soft: number) =>
    1 - within(Math.min(at / soft + 0.5, (rows * deep - at) / soft + 0.5))
  const share = (x: number, y: number) => (wall(x, y) < 1e4 ? lit(nearer(y) - edge, 1.5 * deep) : 1)
  const { at } = penumbraOf({
    ...{ size, wall, normal, share, suns: [[...normal, 0.1]] },
    distance: (x, y) => (share(x, y) < 1 ? radius / 0.1 : -1),
  })
  const exact = (y: number) =>
    1 - litShare(nearer(y) - edge, radius) + litShare(nearer(y) - edge - rows * deep, radius)
  const drawn = (y: number) => 255 * at(middle, y)
  return {
    drawn,
    error: () =>
      mean(
        Array.from({ length: 21 }, (_, i) => row - 8 + i).map((y) =>
          Math.abs(drawn(y) - 255 * exact(y)),
        ),
      ),
  }
}

// Told by its long axis alone, the ellipse was gathered over cells wider than it is narrow: 49 255ths where the taps were 5 off.
for (const [ratio, size, lean, row, major, rows, taps] of [
  ...[[0.28, 256, 0.1, 150, 12, 3, 6], [0.28, 256, 0.1, 150, 12, 1e3, 3.8]], // prettier-ignore
  ...[[0.28, 256, 0.1, 150, 24, 3, 7.8], [0.28, 256, 0.1, 150, 24, 1e3, 9]], // prettier-ignore
  ...[[0.38, 256, 0.2, 150, 12, 3, 6.6], [0.38, 256, 0.2, 150, 12, 1e3, 3.8]], // prettier-ignore
  ...[[0.38, 256, 0.2, 150, 24, 3, 7.7], [0.38, 256, 0.2, 150, 24, 1e3, 11.4]], // prettier-ignore
  ...[[0.2, 512, 0.1, 280, 24, 3, 5.3], [0.2, 512, 0.1, 280, 24, 1e3, 3.7]], // prettier-ignore
  ...[[0.11, 512, 0.05, 270, 24, 4, 5.4], [0.11, 512, 0.05, 270, 24, 1e3, 2.1]], // prettier-ignore
  [0.59, 256, 0.6, 130, 24, 1e3, 15],
] as const)
  test(`a ground's penumbra ${ratio} as narrow as its ${major} pixels are long, ${rows} rows deep, is no farther from the exact one than the taps'`, () => {
    const error = ground(size, lean, row, major, rows).error()
    assert.ok(error < taps, `${error} against ${taps}`)
  })

// The long axis held to the reach at the least cosine held the short one with it: 13 pixels for 32.
test('an ellipse of 320 pixels by 32 reaches 32 pixels along both its axes', () => {
  const row = 150
  const { drawn } = ground(256, 0.1, row, 900, 1e3)
  for (const away of [-20, -10, 0, 10, 20]) {
    const exact = 255 * (1 - litShare(away, 32))
    assert.ok(Math.abs(drawn(row + away) - exact) < 12, `${away}: ${drawn(row + away)}, ${exact}`)
  }
})

// A cell held one surface, the first of two that cover it alike: the shadow on a strip of five pixels was soft or hard by its column.
for (const radius of [6, 12, 24])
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
