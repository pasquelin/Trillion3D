// A transmissive surface is lit in forward and composed as a thin translucent layer over the
// distorted opaque scene, and the image it yields is the one the material equations predict, drawn
// from its pages (`waterPassPage.ts`).
//
// Four cases, each read at the tile's centre where the view is face-on: a basin whose declared
// thickness is the ground's depth; the same basin declared five times deeper, which must render
// the same pixel because the volume ends where the opaque scene begins; a surface in front of
// nothing, which must let the display background through instead of a black radiance; and the
// same tile with no transmission, which stays an ordinary blend. Every case then holds its image:
// no work in a still scene.
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import {
  runPageProof,
  assertSoundProof,
  type PageProofResult,
} from '../../kit/device/enginePageProof.ts'
import { linearToSrgb8, srgbToLinear } from '../../../packages/math/src/color/color.ts'
import { BACKGROUND, CASES, GROUND, WATER, type WaterCase } from './waterPassCases.ts'

interface WaterCaseReading {
  name: string
  centre: number[]
  drawsFirst: number
  moved: number[]
  heldLast: boolean
  drawsLast: number
}

interface Result extends PageProofResult {
  cases?: WaterCaseReading[]
}

/** What a dielectric that gives no specular reflects at normal incidence: 0.08 × the default specular 0.5 (`surfaceF0`). Its index of
 *  refraction bends the light through the layer; it does not set the reflectance. */
const F0 = 0.08 * 0.5

/** The page's background in linear light: the scene's colour where nothing is drawn, which a layer over it multiplies as any scene. */
const NOTHING = [BACKGROUND >> 16, (BACKGROUND >> 8) & 255, BACKGROUND & 255].map((byte) =>
  srgbToLinear(byte / 255),
)

/**
 * A case's centre, face-on, as the thin translucent layer composes it (`docs/sdk/material-graph/thin-translucent.md`; `thinLayerOf`,
 * `thinAdd`), under no declared light — the page declares none: the lit layer shows its colour, nothing is reflected. The lit layer covers
 * `top`, the largest of one minus the transmission, the metalness (none) and the roughness; what lies behind keeps the base colour, the
 * attenuation over the thickness down to the opaque scene behind at most — all of it where nothing lies behind —, what Fresnel leaves at
 * entry and again at exit, and what the lit layer does not cover. The ground lies behind the tile's centre, or aside of it, where the
 * centre sees the page's background.
 */
function composed(kase: WaterCase) {
  const top = Math.max(1 - kase.transmission, WATER.roughness),
    aside = kase.groundX !== 0
  const behind = aside ? NOTHING : GROUND.color,
    path = Math.min(kase.thickness, aside ? Infinity : GROUND.depth)
  return WATER.tint.map((tint, i) => {
    const absorbed = tint * WATER.attenuationColor[i] ** (path / WATER.attenuationDistance)
    return linearToSrgb8(top * tint + absorbed * (1 - F0) ** 2 * (1 - top) * behind[i])
  })
}

const EXPECTED = Object.fromEntries(CASES.map((kase) => [kase.name, composed(kase)]))
/** Display levels the composition may round to on a channel. */
const TOLERANCE = 3

test('the water pass composes the predicted image and holds it', async () => {
  const result = (await runPageProof(
    resolve(import.meta.dirname, 'waterPassPage.ts'),
    'waterPass',
    'run',
  )) as Result
  assertSoundProof(result)
  const cases = result.cases ?? []
  assert.equal(cases.length, 4, 'four cases')
  for (const c of cases) {
    const name = c.name
    const want = EXPECTED[c.name]
    c.centre.forEach((value, i) =>
      assert.ok(
        Math.abs(value - want[i]) <= TOLERANCE,
        `${name}: centre ${c.centre} differs from the predicted ${want}`,
      ),
    )
    assert.ok(c.drawsFirst >= 1, `${name}: the surface was not drawn`)
    assert.deepEqual(c.moved, [0, 0, 0, 0], `${name}: the still image moved between frames`)
    assert.equal(c.heldLast, true, `${name}: the still image was never held`)
    assert.equal(c.drawsLast, 0, `${name}: a held image still drew`)
  }
})
