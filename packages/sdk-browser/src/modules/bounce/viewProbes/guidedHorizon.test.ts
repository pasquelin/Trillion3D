// The horizon of a guided probe under a white sky (`viewProbeGuidedRays`), on the shipped WGSL: the rays drawn (`spGuidedRay`), the composite and the
// spatial filter's three passes. A direction of a texel the horizon cuts lies under it at some images: no pixel asks the texel then, and the
// filter fills the hole by the probes beside it. Their texel is asked at one, on average, at nothing where no ray fell and at the ray's weight
// where one did: a hole filled by the ones a ray fell in alone read the weight in place of the light (#1663). Every texel the horizon lets see
// the sky reads one, whatever the last image led the rays to.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { equalAreaDecode as decodeWgsl } from '../../../../../math/src/wgsl/octahedral.ts'
import { wgslModule } from '../../../../../math/src/wgsl/assemble.ts'
import { mean } from '../../../../../math/src/scalar/quantile.ts'
import { RAYS, guidedProbe } from './guidedRays.fixture.ts'
import { SIDE, stillProbes, type Hit } from './stillProbes.fixture.ts'

const { equalAreaDecode } = shaderRun<{ equalAreaDecode: (uv: number[]) => number[] }>(
  wgslModule(decodeWgsl),
  ['equalAreaDecode'],
  {},
)
/** The height over the horizon of the point `at` of texel `t`. */
const height = (t: number, at: readonly number[]) =>
  equalAreaDecode([((t % SIDE) + at[0]!) / SIDE, (Math.floor(t / SIDE) + at[1]!) / SIDE])[2]!
/** The texel overhead the last image's light all came from. */
const BRIGHT = 3 * SIDE + 3
const CORNERS = [0, 1, 2, 3].map((k) => [k & 1, k >> 1])
/** The texels the horizon cuts: a corner above it, another under. */
const CUT = Array.from({ length: RAYS }, (_, t) => t).filter((t) => {
  const heights = CORNERS.map((at) => height(t, at))
  return heights.some((z) => z > 1e-6) && heights.some((z) => z < -1e-6)
})

test('a texel the horizon cuts reads one under a white sky after the filter, whatever the rays’ weights', () => {
  let image = -1,
    of = -1
  let probe = guidedProbe([], 1e6)
  const still = stillProbes(
    (lane, at, p, noise): Hit => {
      if (at !== image || p !== of) {
        const pdf = Array.from({ length: RAYS }, (_, t) =>
          height(t, noise) < 0 ? -1 : t === BRIGHT ? 4 : 0.005,
        )
        probe = guidedProbe(pdf, 1e6)
        ;[image, of] = [at, p]
      }
      const word = probe.spGuidedRay(lane, 32, (0.5 + 0.6180339887 * (at * 9 + p)) % 1)
      const none = probe.spRayNone(word)
      return { light: none ? 0 : 1, distance: none ? 0 : 500, word }
    },
    undefined,
    { guided: true, passes: 3 },
  )
  const read: number[] = []
  still.run(1, 120, (_, texels) =>
    texels.forEach((texel, i) => {
      const side = 3 * SIDE
      const t = (Math.floor(i / side) % SIDE) * SIDE + ((i % side) % SIDE)
      if (CUT.includes(t)) read.push(texel[0]!)
    }),
  )
  const light = mean(read)
  assert.ok(Math.abs(light - 1) < 0.04, `the texels the horizon cuts read ${light}`)
})
