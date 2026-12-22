// Two faces that meet at a fold (`penumbraWgsl.ts`): the depths of the two are near ones there, and their normals alone tell the
// penumbra of one from the shadow of the other.
import test from 'node:test'
import assert from 'node:assert/strict'
import { minOf } from '../../../../../../math/src/sequence/lists.ts'
import { unit, type Vec3 } from '../../../../../../math/src/vector/vectorTuple.ts'
import { litShare, mean, penumbraOf } from './penumbra.fixture.ts'

const SIZE = 128
const MIDDLE = SIZE / 2
const PIXEL = 20 / SIZE

/** Two faces that lean by `lean` each way from an upright fold at the middle, 10 from the eye, the sun straight on the right one. */
function fold(lean: number, share: (x: number, y: number) => number, reach: (x: number) => number) {
  const [left, right] = [-1, 1].map((side): Vec3 =>
    unit([side * Math.sin(lean), 0, Math.cos(lean)]),
  ) as [Vec3, Vec3]
  const normal = (x: number) => (x < MIDDLE ? left : right)
  return penumbraOf({
    share,
    distance: (x, y) => (share(x, y) < 1 ? (reach(x) * PIXEL) / 0.1 : -1),
    wall: (x) => {
      const n = normal(x)
      return (10 * n[2]) / (n[2] - n[0] * (((x + 0.5) * 2) / SIZE - 1))
    },
    normal,
    suns: [[...right, 0.1]],
    size: SIZE,
  })
}

test('the dark face of a fold spreads no penumbra over the lit one', () => {
  for (const lean of [0.3, 0.6, 1])
    for (const radius of [8, 20]) {
      const { at } = fold(
        lean,
        (x) => (x < MIDDLE ? 0 : 1),
        () => radius,
      )
      const least = minOf([0, 1, 2, 4, 8].map((i) => 255 * at(MIDDLE + i, 66)))
      assert.ok(least > 245, `lean ${lean}, ${radius} pixels: ${least}`)
    }
})

test('a near occluder on one face of a fold does not narrow a far one’s penumbra on the other', () => {
  for (const lean of [0.3, 0.6, 1]) {
    const radius = 20
    const { at } = fold(
      lean,
      (x, y) => (x < MIDDLE ? 0 : Math.max(0, Math.min(1, (y + 0.5 - MIDDLE) / 1.5 + 0.5))),
      (x) => (x < MIDDLE ? 2 : radius),
    )
    const errors: number[] = []
    for (let x = MIDDLE; x < MIDDLE + 6; x++)
      for (let y = MIDDLE - radius; y <= MIDDLE + radius; y += 2)
        errors.push(255 * Math.abs(at(x, y) - litShare(y + 0.5 - MIDDLE, radius)))
    assert.ok(mean(errors) < 12, `lean ${lean}: ${mean(errors)}`)
  }
})
