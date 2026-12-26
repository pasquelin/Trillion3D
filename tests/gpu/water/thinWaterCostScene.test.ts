// The thin water's cost scene: the shares it names are those a camera of its place and field sees, ray by ray.
import test from 'node:test'
import assert from 'node:assert/strict'
import { perspectiveSlope } from '../../../packages/math/src/projection/camera.ts'
import { CASES, FIELD, LOOK, shareOf, sideOf } from './thinWaterCostScene.ts'

const SIZES = [
  [1920, 1080],
  [4112, 2288],
] as const

/** The share of the rays of a view, one every eighth pixel, that meet the ground inside a square of `side`. */
function rayShare(side: number, [width, height]: (typeof SIZES)[number]) {
  const slope = perspectiveSlope(FIELD),
    [, up, back] = LOOK.eye
  let inside = 0,
    rays = 0
  for (let py = 4; py < height; py += 8)
    for (let px = 4; px < width; px += 8) {
      const x = ((2 * px) / width - 1) * slope * (width / height),
        y = (1 - (2 * py) / height) * slope
      // The view's axes 45 degrees down: forward (0, -1, -1), up (0, 1, -1), each over the root of two.
      const fall = (1 - y) * Math.SQRT1_2,
        ahead = (1 + y) * Math.SQRT1_2,
        reach = up / fall
      rays++
      if (Math.abs(x * reach) <= side / 2 && Math.abs(back - ahead * reach) <= side / 2) inside++
    }
  return inside / rays
}

for (const size of SIZES)
  test(`the water covers the share its case names at ${size.join(' × ')}`, () => {
    const aspect = size[0] / size[1]
    for (const share of [CASES.sixteenth, CASES.quarter, CASES.whole]) {
      const side = sideOf(share, aspect)
      assert.ok(Math.abs(shareOf(side, aspect) - share) < 1e-6)
      assert.ok(Math.abs(rayShare(side, size) - share) < 0.002, `${share}`)
    }
  })

test('a view too wide for the widest water is refused', () => {
  assert.throws(() => sideOf(CASES.whole, 2560 / 1080), /wider than the water/)
})
