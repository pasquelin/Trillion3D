// The receiver-plane biases of the rays, run from the shipped WGSL: the plane's lift is twice the
// depth it climbs toward the light over a step, never below 0; a sun ray's bias is that lift over
// its start dither, the slope held, less what its start offset gained (it reads no page); a local
// ray takes the lift from its receiver to the centre of the texel its start falls in, held to a cap.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { wgslConstants } from '../../../../materials/texture/shaderRule.fixture.ts'
import { Mat } from '../../../../materials/texture/shaderRunMatrix.fixture.ts'
import { pagedShadowSunsProjectionWgsl } from '../../../../modules/shadows/kit.fixture.ts'
import { pagedShadowLayout } from '../layout.ts'
import { IDENTITY_MATRIX4 } from '../../../../../../math/src/matrix/matrix4.ts'

const CODE = pagedShadowSunsProjectionWgsl(
  pagedShadowLayout({
    coverMode: 'suns',
    fullMapCapacity: 127,
    sunMapCapacity: 35,
  }),
)
const K = wgslConstants(CODE)
const TEXELS = K.PAGED_SHADOW_LEVEL0_TEXELS
/** A mapped, drawable entry at the pool's first page: the word the table reads give. */
const MAPPED = (K.PAGED_SHADOW_ENTRY_MAPPED_BIT | K.PAGED_SHADOW_ENTRY_DRAWABLE_BIT) >>> 0
/** World = map UV, a depth unit a unit of the sun level's depth: `lightViewToClip[2][2]` is -0.01. */
const IDENTITY = Array.from(IDENTITY_MATRIX4)
const DEPTH_PER_UNIT = -0.01
const record = {
  shiftedToMapUv: new Mat(IDENTITY),
  lightViewToClip: new Mat(IDENTITY.map((v, i) => (i === 10 ? DEPTH_PER_UNIT : v))),
}
/** The biases run over a map `rec` whose table words are all `word`. */
const biasOver = (rec: object, word: number) =>
  shaderRun<{
    pagedShadowPlaneLift: (slope: number[], offset: number[]) => number
    pagedShadowSunDitherBias: (
      m: object,
      offsetUv: number[],
      startOffset: number,
      slope: number[],
    ) => number
    pagedShadowLocalPlaneBias: (m: object, start: number[], slope: number[], cap: number) => number
  }>(CODE, ['pagedShadowPlaneLift', 'pagedShadowSunDitherBias', 'pagedShadowLocalPlaneBias'], {
    ...K,
    pagedShadowProjectionData: [rec],
    pagedShadowTableEntryOf: () => 0,
    pagedShadowTableWord: () => word,
  })
const bias = biasOver(record, MAPPED)
const map = { handle: { id: 0 }, mip: 0 }
/** A texel's UV a quarter texel left of its centre in X and right of it in Y. */
const UV = [10.25 / TEXELS, 20.75 / TEXELS]
/** The centre offset there, in UV: a quarter texel right in X, a quarter left in Y. */
const CENTRE = [0.25 / TEXELS, -0.25 / TEXELS]

test('the lift is twice the plane’s climb over the step, and never below 0', () => {
  assert.equal(bias.pagedShadowPlaneLift([0.01, 0.02], [0.5, 0.25]), 2 * (0.005 + 0.005))
  assert.equal(bias.pagedShadowPlaneLift([0.01, 0], [-0.5, 0]), 0)
})

test('a sun ray’s dither bias follows the slope held to 0.05, less the depth its start offset gained', () => {
  const dither = { offset: [2, 0], slope: [0.2, 0] }
  const lift = 2 * 0.05 * 2
  assert.ok(
    Math.abs(bias.pagedShadowSunDitherBias(map, dither.offset, 0, dither.slope) - lift) < 1e-7,
  )
  const gained = 5 * Math.abs(DEPTH_PER_UNIT)
  const reduced = bias.pagedShadowSunDitherBias(map, dither.offset, 5, dither.slope)
  assert.ok(
    Math.abs(reduced - (lift - gained)) < 1e-7,
    'what the start offset gained is not added twice',
  )
  assert.equal(
    bias.pagedShadowSunDitherBias(map, dither.offset, 40, dither.slope),
    0,
    'never below 0',
  )
  assert.equal(bias.pagedShadowSunDitherBias(map, [0, 0], 0, dither.slope), 0, 'no dither, no bias')
  assert.equal(
    bias.pagedShadowSunDitherBias(map, [-2, 0], 0, dither.slope),
    0,
    'a dither down the plane lifts nothing',
  )
})

test('a sun ray’s dither bias reads no page: unmapped texels change nothing', () => {
  const unmapped = biasOver(record, 0)
  const args: [number[], number, number[]] = [[2, 0.5], 3, [0.2, 0.1]]
  assert.equal(
    unmapped.pagedShadowSunDitherBias(map, ...args),
    bias.pagedShadowSunDitherBias(map, ...args),
    'the bias is the step’s and the start offset’s alone',
  )
})

test('a local ray’s bias is the lift to the centre of its texel, held to the cap', () => {
  const start = [UV[0], UV[1], 0.5]
  const one = bias.pagedShadowLocalPlaneBias(map, start, [4096, 0], 1)
  assert.ok(Math.abs(one - 2 * 4096 * CENTRE[0]) < 1e-6, `${one}`)
  assert.equal(bias.pagedShadowLocalPlaneBias(map, start, [4096, 0], 0.1), 0.1)
  assert.equal(
    bias.pagedShadowLocalPlaneBias(map, start, [0, 4096], 1),
    0,
    'a centre behind the start lifts nothing',
  )
  const centred = [10.5 / TEXELS, 20.5 / TEXELS, 0.5]
  assert.equal(
    bias.pagedShadowLocalPlaneBias(map, centred, [4096, 4096], 1),
    0,
    'a start on the centre needs none',
  )
})
