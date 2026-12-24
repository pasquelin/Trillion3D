// The family's reference counts the light a body sends back of what the others throw on it (`runtimeFamilyLight.ts`): a body of the
// standard material, lit by the emitting bodies and by what the floor reflects of them, brings that light back along a ray as well as its
// own emission. Each case here has a closed form the expected image's draws must find.
import test from 'node:test'
import assert from 'node:assert/strict'
import { lcgRandom } from '../../../packages/math/src/sequence/random.ts'
import type { Vec3 } from '../../../packages/math/src/vector/vectorTuple.ts'
import type { FamilyCase, Rgb, Shape } from './runtimeFamilyCases.ts'
import { radiance } from './runtimeFamilyLight.ts'

/** A still, opaque shape of `kind` at `centre`, of half sides `size`, emitting `emission`, of colour `albedo`. */
const still = (
  kind: Shape['kind'],
  size: Shape['size'],
  centre: Shape['centre'],
  emission: Rgb,
  albedo: Rgb,
): Shape => ({
  kind,
  size,
  centre,
  yaw: 0,
  pitch: 0,
  emission,
  albedo,
  opacity: 1,
  move: [0, 0, 0],
  weight: 0,
})

/** A case of `shapes` over a floor `metal` or not, of roughness `roughness`. */
const scene = (shapes: Shape[], metal: boolean, roughness: number): FamilyCase => ({
  seed: 1,
  shapes,
  floor: { metal, roughness, albedo: [1, 1, 1] },
  eye: [0, 5, 0],
  target: [0, 0, 0],
  fov: 50,
  temporal: false,
})

/** The mean radiance `count` draws bring back along the ray `o + t d`. */
function mean(c: FamilyCase, o: Vec3, d: Vec3, count = 4000) {
  const random = lcgRandom(7)
  let sum = 0
  for (let k = 0; k < count; k++) sum += radiance(c, o, d, random).rgb[0]
  return sum / count
}

/** An emitting ceiling of radiance 1, wide enough to fill the sky of anything under it. */
const ceiling = still('quad', [1000, 1000, 0], [0, 10, 0], [1, 1, 1], [0, 0, 0])

test('a dark body under a lit sky sends back its colour’s share of it', () => {
  // A grey disc facing the ceiling: Lambert's half of the light, less the Fresnel share its surface
  // reflects, plus that share's own lobe — within a few hundredths of the colour, never nothing.
  const c = scene(
    [ceiling, still('disc', [0.5, 0, 0], [0, 1, 0], [0, 0, 0], [0.5, 0.5, 0.5])],
    false,
    0.3,
  )
  const got = mean(c, [0, 5, 0], [0, -1, 0])
  assert.ok(Math.abs(got - 0.5) < 0.03, `${got}`)
})

test('a body over a mirror floor is lit by what the floor reflects', () => {
  // The disc's underside sees the ceiling in the mirror, but for the cone its own image hides: under
  // 14° of its normal, a cosine-weighted share of sin²(atan(0.25)) = 1/17.
  const c = scene(
    [ceiling, still('disc', [0.5, 0, 0], [0, 1, 0], [0, 0, 0], [0.5, 0.5, 0.5])],
    true,
    0,
  )
  const got = mean(c, [0, 0.5, 0], [0, 1, 0])
  assert.ok(Math.abs(got - 0.5 * (16 / 17)) < 0.03, `${got}`)
})

test('a body’s emission is brought back as before, its reflected light added', () => {
  // A white emitting sphere alone in the dark, met at its top, which sees the black sky alone:
  // its radiance there is its emission.
  const c = scene([still('sphere', [1, 0, 0], [0, 2, 0], [3, 3, 3], [1, 1, 1])], false, 0.3)
  assert.equal(mean(c, [0, 5, 0], [0, -1, 0], 50), 3)
})
