// The edge test's rounding (`traceFilteredWgsl.ts`, `PAGED_SHADOW_PCF_EDGE_ROUNDING`), in 32-bit floats: the plane the taps
// compare a texel with, `point.z + dot(slope, centre − point.xy) + halfClimb`, summed by a compiler in any order, with
// or without a fused multiply-add, never lies under the test's least less its rounding, nor over its greatest plus it,
// at any texel of the tile, on a sun's level, a local map's mip and a coarse one, from flat to past the steepest plane.
// The shipped WGSL runs in doubles (`edgeTest.test.ts`): this is the GPU's arithmetic, its every rounding kept.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mulberry32 } from '../../../../../../math/src/sequence/random.ts'
import { wgslConstants } from '../../../../materials/texture/shaderRule.fixture.ts'
import { pagedShadowSunsProjectionWgsl } from '../../../../modules/shadows/kit.fixture.ts'
import { LAYOUT } from './edgeWorld.fixture.ts'

const f = Math.fround
const ROUNDING = wgslConstants(
  pagedShadowSunsProjectionWgsl(LAYOUT),
).PAGED_SHADOW_PCF_EDGE_ROUNDING!
/** A fused multiply-add: the product exact (two f32 fit a double's mantissa), one rounding. */
const fma = (a: number, b: number, c: number) => f(a * b + c)
type Sum = (z: number, s: number[], d: number[], lift: number) => number
/** The orders a compiler may sum the plane in: as written, the dot fused, the lift first, reassociated. */
const ORDERS: Sum[] = [
  (z, s, d, lift) => f(f(z + f(f(s[0]! * d[0]!) + f(s[1]! * d[1]!))) + lift),
  (z, s, d, lift) => f(f(z + fma(s[1]!, d[1]!, f(s[0]! * d[0]!))) + lift),
  (z, s, d, lift) => fma(s[1]!, d[1]!, fma(s[0]!, d[0]!, f(z + lift))),
  (z, s, d, lift) => f(z + f(f(f(s[0]! * d[0]!) + f(s[1]! * d[1]!)) + lift)),
  (z, s, d, lift) => f(f(f(z + lift) + f(s[0]! * d[0]!)) + f(s[1]! * d[1]!)),
]

test('the taps’ plane at a texel lies within the edge test’s bounds and rounding, in any order of its sums', () => {
  const random = mulberry32(1555)
  let checked = 0
  for (let trial = 0; trial < 20000; trial++) {
    const size = [16384, 4096, 128][trial % 3]!
    // A depth near the light's (a sun's middle range) or far off a local light (perspective depths fall fast).
    const z = f(trial % 2 ? random() : random() * 1e-3)
    const steep = [0, 0.01, 0.2, 0.4, 2][Math.floor(random() * 5)]!
    const slope = [f((random() * 2 - 1) * steep), f((random() * 2 - 1) * steep)]
    const texel = f(1 / size)
    const position = [f(random() * (size - 8) + 4), f(random() * (size - 8) + 4)]
    const p = [f((position[0]! + 0.5) / size), f((position[1]! + 0.5) / size)]
    const lift = f(f(f(0.5 * f(Math.abs(slope[0]!) + Math.abs(slope[1]!))) * texel))
    // A tile's texels of the window: one to four a side, around the point.
    const first = position.map((x) => Math.floor(x) - 1)
    const a = first.map((x) => x + Math.floor(random() * 4))
    const b = a.map((x, i) => Math.min(first[i]! + 3, x + Math.floor(random() * 4)))
    const centre = (k: number) => f(f(k + 0.5) / size)
    const up = slope.map((s) => s >= 0)
    const low = [0, 1].map((i) => f(centre(up[i] ? a[i]! : b[i]!) - p[i]!))
    const high = [0, 1].map((i) => f(centre(up[i] ? b[i]! : a[i]!) - p[i]!))
    for (const sum of ORDERS) {
      const least = sum(z, slope, low, lift),
        most = sum(z, slope, high, lift)
      const terms = f(
        f(
          f(Math.abs(z)) +
            f(
              f(Math.abs(slope[0]!) * Math.max(Math.abs(low[0]!), Math.abs(high[0]!))) +
                f(Math.abs(slope[1]!) * Math.max(Math.abs(low[1]!), Math.abs(high[1]!))),
            ),
        ) + lift,
      )
      const rounding = f(terms * ROUNDING)
      const [under, over] = [f(least - rounding), f(most + rounding)]
      for (let y = a[1]!; y <= b[1]!; y++)
        for (let x = a[0]!; x <= b[0]!; x++)
          for (const taps of ORDERS) {
            const at = taps(z, slope, [f(centre(x) - p[0]!), f(centre(y) - p[1]!)], f(lift * 1))
            assert.ok(under <= at && at <= over, `${under} ≤ ${at} ≤ ${over}`)
            checked++
          }
    }
  }
  assert.ok(checked > 1e6, `${checked} sums`)
})
