// The lobe the engine traces over the family's floor, as its shipped rules draw it: the roughness the smooth bias pulls toward a
// mirror (`reflectionSmoothed`), held to the engine's smoothest lobe (`lobeAlpha`), its rays drawn among the visible normals
// (`visibleGgxHalf`) over all but the sampling bias's share of the cap nearest the horizon (`reflectionSampleDirection`,
// `sampleWgsl.ts`) — so the mean of the expected image's rays is the mean the history of the engine's rays converges to.
import type { Vec3 } from '../../../packages/math/src/vector/vectorTuple.ts'
import { reflect } from '../../../packages/math/src/vector/vectorTuple.fixture.ts'
import { TAU } from '../../../packages/math/src/constants.ts'
import { clamp } from '../../../packages/math/src/scalar/reals.ts'
import { halton } from '../../../packages/math/src/sequence/halton.ts'
import { length2, length3 } from '../../../packages/math/src/vector/vector.ts'
import { ROUGHNESS_FLOOR } from '../../../packages/sdk-browser/src/lighting/shaderConstants.ts'
import { defaultReflections } from '../../../packages/sdk-core/src/contracts/reflectionResolve.ts'

/** The roughness a lobe of roughness `rough` is traced with: under the smooth bias, pulled toward a mirror by a smoothstep (`reflectionSmoothed`). */
export function tracedRoughness(rough: number) {
  const { smoothBias } = defaultReflections()
  const x = smoothBias > 0 ? clamp(rough / smoothBias, 0, 1) : 1
  return rough * x * x * (3 - 2 * x)
}

/** The width α of the lobe traced over a floor of roughness `rough`: its traced roughness held to the smoothest the engine draws, squared (`lobeAlpha`). */
export const tracedAlpha = (rough: number) => clamp(tracedRoughness(rough), ROUGHNESS_FLOOR, 1) ** 2

/** A half vector among the normals the eye sees, in the frame of the normal (z), the view `v` in it: the engine's `visibleGgxHalf`, isotropic. */
function visibleHalf(e: [number, number], alpha: number, v: Vec3): Vec3 {
  const seenLength = length3(alpha * v[0], alpha * v[1], v[2])
  const seen: Vec3 = [(alpha * v[0]) / seenLength, (alpha * v[1]) / seenLength, v[2] / seenLength]
  const a = clamp(alpha, 0, 1)
  const wide = 1 + length2(v[0], v[1])
  const k = (wide * wide - a * a * wide * wide) / (wide * wide + a * a * v[2] * v[2])
  const z = 1 + (-k * seen[2] - 1) * e[1]
  const sine = Math.sqrt(clamp(1 - z * z, 0, 1))
  const phi = TAU * e[0]
  const h = [sine * Math.cos(phi) + seen[0], sine * Math.sin(phi) + seen[1], z + seen[2]]
  const stretched: Vec3 = [alpha * h[0], alpha * h[1], Math.max(0, h[2])]
  const length = length3(...stretched)
  return length > 0
    ? [stretched[0] / length, stretched[1] / length, stretched[2] / length]
    : [0, 0, 1]
}

/** The floor's frame as the engine lays it (`reflectionFrameOf` with no axis: `tangentFallback` of the up normal, and the normal across it). */
const T: Vec3 = [-1, 0, 0],
  B: Vec3 = [0, 0, 1]

/** The `count` directions of the lobe of a floor of roughness `rough` seen along `v` (unit, from the floor to the eye) the expected image averages:
 *  the engine's draw on a Hammersley set, `(halton₂(k), (k + ½) / count)` in place of its blue noise. */
export function lobeDirections(rough: number, v: Vec3, count: number): Vec3[] {
  const alpha = tracedAlpha(rough),
    bias = defaultReflections().samplingBias
  const local: Vec3 = [v[0] * T[0] + v[2] * T[2], v[0] * B[0] + v[2] * B[2], Math.max(v[1], 1e-4)]
  const out: Vec3[] = []
  for (let k = 0; k < count; k++) {
    const h = visibleHalf([halton(k, 2), ((k + 0.5) / count) * (1 - bias)], alpha, local)
    const world: Vec3 = [h[0] * T[0] + h[1] * B[0], h[2], h[0] * T[2] + h[1] * B[2]]
    out.push(reflect([-v[0], -v[1], -v[2]], world))
  }
  return out
}
