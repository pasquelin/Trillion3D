// The ramp a sun's and a spot's classic shadow falls over (`classicTraceWgsl.ts`, `classicRampScale`): the reference's, in
// distance (`classicBias.fixture.ts` brings it out of the normalised depth range the reference gives it in), taken to the
// depth of the map the receiver reads by the depth a unit of distance takes there (`pagedShadowMapDepthScale` for a cascade,
// `pagedShadowDepthPerDistance` for a spot). The shipped `classicSun` and `classicSpot` run in JavaScript (`shaderRun`), every
// texel of their filter's window holding one stored depth, at depth scales their maps have: a cascade is drawn in a
// clipmap level deep a thousand times its radius (`shadowClipmapZRangeScale`), a spot's map is a perspective one whose
// depth a unit of distance takes falls with the square of the distance from its near plane (0.1 cm). The sun's is also
// shaded in f32 (`F32_SCOPE`), at the fine depths of a deep cascade.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { F32_SCOPE } from '../../shaderRunF32.fixture.ts'
import { pagedShadowLayout } from '../pagedShadow/layout.ts'
import { pagedShadowSunsProjectionWgsl } from '../../../modules/shadows/kit.fixture.ts'
import { cascadeBiasInDistance, spotBiasInDistance } from './classicBias.fixture.ts'
import { classicBiasWord } from './classicView.ts'

const program = pagedShadowSunsProjectionWgsl(
  pagedShadowLayout({ coverMode: 'suns', fullMapCapacity: 127, sunMapCapacity: 35, classic: true }),
)

/** The light's own factors, the reference's defaults (`classicBiasWord()`). */
const USER = { userBias: 0.5, userSlope: 0.5 }
/** The sun's one cascade, from the near plane at 1 to 10 at a field of 45° each side: the sphere of its slice centres on
 *  its far plane, through its far corners (√200); its depth bias and resolution, the reference's. */
const CASCADE = { distance: 10, radius: Math.sqrt(200), depthBias: 10, resolution: 2048 }
/** The spot's range, the reference's transition scale and its map's near plane. */
const SPOT = { range: 6, transitionScale: 60, near: 0.001 }
/** The ramps in distance (a spot's in the fixture's centimetres, whose near plane is 0.1). */
const SUN_RAMP = cascadeBiasInDistance(
  CASCADE.radius,
  CASCADE.resolution,
  CASCADE.depthBias,
  0,
  USER,
  0,
).transition
const SPOT_RAMP =
  spotBiasInDistance(1, 0, 0, SPOT.transitionScale, SPOT.range * 100, USER, 0).transition / 100

/** The view's words: the sun's cascade in slot 0 (its map 0, no fade-out), its bias and resolution, the spot's
 *  transition scale, the near plane; no receiver bias, so a receiver facing its light keeps the ramp whole. */
const classic = Array.from({ length: 20 }, () => [0, 0, 0, 0])
classic[0] = [CASCADE.distance, 1, 0, 1]
classic[1] = [0, 0, 1e9, 0]
classic[16] = [CASCADE.depthBias, 0, 0, CASCADE.resolution]
classic[18] = [0, 0, SPOT.transitionScale, 0]
classic[19] = [1, 0, 0, 0]
const IDENTITY = [0, 1, 2, 3].map((i) => [0, 1, 2, 3].map((j) => (i === j ? 1 : 0)))

type Ref = { get: () => object; set: (value: object) => void }
type Shadows = {
  classicSun: (...args: unknown[]) => number
  classicSpot: (...args: unknown[]) => number
}

/** The shipped shadows of a receiver at map depth `receiver`, every texel of the window holding `stored`, a unit of
 *  distance `perDistance` deep in the map; shaded in f32 (`F32_SCOPE`) where `f32`. */
const shadowsOf = (stored: number, receiver: number, perDistance: number, f32 = false) =>
  shaderRun<Shadows>(program, ['classicSun', 'classicSpot'], {
    ...(f32 ? F32_SCOPE : {}),
    pagedShadowView: {
      isOrtho: 0,
      classic,
      viewForward: [0, 0, 1],
      shiftedEye: [0, 0, 0],
      viewToClip: IDENTITY,
    },
    classicDepthAt: () => [1, stored],
    classicResidentMip: () => 0,
    pagedShadowTexelsAtLevel: () => 64,
    pagedShadowLightMapOn: (m: Ref) => m.set({ ...m.get(), mapPoint: [0.5, 0.5, receiver, 1] }),
    perspectiveDivide: () => [0.5, 0.5, receiver],
    pagedShadowMapDepthScale: () => perDistance,
    pagedShadowDepthPerDistance: () => perDistance,
    pagedShadowProjectionOf: () => ({ levelsLeft: 0, finestMip: 0 }),
    pagedShadowHandleFromId: () => 0,
    pagedShadowHandleOffset: () => 0,
  })

/** A light record of `kind` (1 spot, 2 sun) at the reference's bias factors. */
const light = (kind: number) => ({
  kind,
  mapId: 0,
  radius: SPOT.range,
  shiftedPosition: [0, 0, 0],
  direction: [0, 0, 1],
  sourceWord: classicBiasWord(),
})
/** A receiver at view depth 5, inside the cascade, facing its light. */
const P = [0, 0, 5],
  n = [0, 0, -1]

/** A kind: its ramp, the maps it is read in (the receiver's depth there and the depth a unit of distance takes), its shadow. */
type Kind = {
  name: string
  ramp: number
  maps: readonly (readonly [number, number])[]
  shadow: (run: Shadows) => number
}
/** A cascade in a level 4096 cm in radius, deep a thousand times it, and one 100 units deep; a spot's map 2 units and half
 *  a unit from its light. */
const KINDS: readonly Kind[] = [
  {
    name: 'sun',
    ramp: SUN_RAMP,
    maps: [
      [0.5, 100 / (4096 * 1001)],
      [0.5, 0.01],
    ],
    shadow: (run) => run.classicSun(light(2), P, n, n),
  },
  {
    name: 'spot',
    ramp: SPOT_RAMP,
    maps: [
      [SPOT.near / 2, SPOT.near / 4],
      [SPOT.near / 0.5, SPOT.near / 0.25],
    ],
    shadow: (run) => run.classicSpot(light(1), P, n, n, 2),
  },
]

test('a sun’s and a spot’s classic shadow fall over the reference’s ramp in distance, whatever depth a unit of distance takes in their map', () => {
  for (const { name, ramp, maps, shadow } of KINDS)
    for (const [receiver, perDistance] of maps)
      // The receiver's own surface drawn a ramp away from the light (the casters' draw bias) lights it; a caster half a
      // ramp before it lets half through, squared by the blur's correction; the proof's mover, 0.4 before the wall, none.
      for (const [before, lit] of [
        [-ramp, 1],
        [ramp / 2, 0.25],
        [0.4, 0],
      ] as const) {
        const got = shadow(shadowsOf(receiver + before * perDistance, receiver, perDistance))
        assert.ok(
          Math.abs(got - lit) < 1e-3,
          `${name}, ${perDistance} a unit, ${before} before: ${got}`,
        )
      }
})

// Shaded in f32, the GPU's precision, at the depths near 0.001 a cascade deep a thousand times its radius holds: the
// transition takes the depths' difference before its scale of about a million, so each texel's visibility follows the
// ramp, where a product of each depth with the scale would round it to steps of an eighth or a quarter.
test('a sun’s classic shadow shaded in f32 falls over its ramp at the fine depths of a deep cascade', () => {
  const perDistance = 100 / (4096 * 1001)
  const receiver = Math.fround(0.001)
  for (const share of [0.1, 0.3, 0.55, 0.85]) {
    const stored = Math.fround(receiver + share * SUN_RAMP * perDistance)
    const texel = 1 - (stored - receiver) / (SUN_RAMP * perDistance)
    const got = KINDS[0]!.shadow(shadowsOf(stored, receiver, perDistance, true))
    assert.ok(
      Math.abs(got - texel * texel) < 1e-3,
      `a caster ${share} of the ramp before: ${got}, want ${texel * texel}`,
    )
  }
})
