// What the casters hand the shadow raster's cull (`renderCandidatesWgsl.ts`, `renderCullWgsl.ts`):
// the errors a level of detail compares, scaled by the placement's smallest axis scale as the
// camera's cut scales them, the candidate's layout, and the cutout of a masked row, evaluated only
// for a depth that can win. (The box that holds the reach of the offsets only in the maps that
// allow them: `renderCull.test.ts`.)

import test from 'node:test'
import assert from 'node:assert/strict'
import { functionsOf, wgslConstants } from '../../../../materials/texture/shaderRule.fixture.ts'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { Mat3 } from '../../../../materials/texture/shaderRunMatrix.fixture.ts'
import { DAG_AXIS_SCALES_WGSL } from '../../../../geometry/dag/shader/primitiveWgsl.ts'
import { f32Bits } from '../../../../../../math/src/float/bits.ts'
import { ROOT_BOX_DOUBLES } from '../../../../placement/roots/rootWorldSends.ts'
import { DRAW_DISTANCE_MARK, DRAW_FAR_WORD } from '../../../../geometry/dag/frameTable.ts'
import { pagedShadowRenderCandidatesWgsl } from './renderCandidatesWgsl.ts'
import { PAGED_SHADOW_OFFSET_GROWS_WGSL } from '../invalidation/boxCullWgsl.ts'
import { pagedShadowRenderRasterWgsl } from './renderRasterWgsl.ts'
import { pagedShadowRenderSoftwareWgsl } from './renderSoftwareWgsl.ts'
import { SUNS_LAYOUT } from '../../../../lighting/shadows/pagedShadow/layout.fixture.ts'

const LAYOUT = SUNS_LAYOUT
const CASTERS = pagedShadowRenderCandidatesWgsl()

test('a placement’s axis scale is the longest of its matrix’s columns, what an error may reach along any axis', () => {
  const { maxAxisScale } = shaderRun<{ maxAxisScale(l: Mat3): number }>(
    DAG_AXIS_SCALES_WGSL,
    ['maxAxisScale'],
    {},
  )
  const stretched = new Mat3([
    [0, 2, 0],
    [0.5, 0, 0],
    [0, 0, 3],
  ])
  // Columns of length 2, 0.5 and 3: a stretched placement.
  assert.equal(maxAxisScale(stretched), 3)
  const sheared = new Mat3([
    [3, 4, 0],
    [0, 1, 0],
    [0, 0, 2],
  ])
  assert.equal(maxAxisScale(sheared), 5)
  assert.equal(
    maxAxisScale(
      new Mat3([
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ]),
    ),
    1,
  )
})

test('the errors a caster hands the cull are scaled by the largest axis scale, a root’s parent staying negative', () => {
  const { pagedShadowRenderErrors } = shaderRun<{
    pagedShadowRenderErrors(...a: unknown[]): number[]
  }>(CASTERS, ['pagedShadowRenderErrors'], {})
  assert.deepEqual(Array.from(pagedShadowRenderErrors(0.5, 2, 0.25)), [0.125, 0.5])
  assert.deepEqual(Array.from(pagedShadowRenderErrors(0.5, -1, 0.25)), [0.125, -1], 'a root')
  // A placement flattened along an axis scales every error to none, but a root still has no parent.
  assert.deepEqual(Array.from(pagedShadowRenderErrors(0.5, -1, 0)), [0, -1])
})

test('a map allows the offset that applies, evaluated always or within the distance its object stops at', () => {
  const { pagedShadowOffsetGrows } = shaderRun<{
    pagedShadowOffsetGrows(...a: unknown[]): boolean
  }>(PAGED_SHADOW_OFFSET_GROWS_WGSL, ['pagedShadowOffsetGrows'], {})
  assert.equal(pagedShadowOffsetGrows(false, true, 0, 0), false, 'does not apply')
  assert.equal(pagedShadowOffsetGrows(true, false, 0, 99), true, 'no distance')
  assert.equal(pagedShadowOffsetGrows(true, false, 4, 4), true)
  assert.equal(pagedShadowOffsetGrows(true, false, 4, 5), false, 'past the distance')
  assert.equal(pagedShadowOffsetGrows(true, true, 4, 5), true, 'always evaluated')
})

// A masked row's fragment asks the pool for its word before it evaluates the cutout: a depth no
// greater than the held one writes nothing (`pagedShadowPoolAtomicMax`), so the cutout of a fragment that
// cannot win is never run. The pixels that win are the same ones.
test('a depth wins the pool only where it is greater than the word held, in the layer’s slice', () => {
  const code = pagedShadowRenderRasterWgsl(LAYOUT)
  const held = [0, 0]
  const joined: unknown[][] = []
  const {
    pagedShadowRenderBeats,
    pagedShadowRenderDepth,
    pagedShadowRenderSlice,
    pagedShadowRenderJoin,
  } = shaderRun<{
    pagedShadowRenderBeats(...a: unknown[]): boolean
    pagedShadowRenderDepth(z: number): number
    pagedShadowRenderSlice(window: number[]): number
    pagedShadowRenderJoin(...a: unknown[]): void
  }>(
    code,
    [
      'pagedShadowRenderBeats',
      'pagedShadowRenderDepth',
      'pagedShadowRenderSlice',
      'pagedShadowRenderJoin',
    ],
    {
      ...wgslConstants(code),
      pagedShadow: { staticSlice: 1 },
      pagedShadowPoolLoad: (_texel: number[], slice: number) => held[slice],
      pagedShadowPoolAtomicMax: (...a: unknown[]) => joined.push(a),
    },
  )
  const bits = (z: number) => pagedShadowRenderDepth(z)
  held[0] = bits(0.5)
  held[1] = bits(0.25)
  // Greater wins, equal and lower do not; reversed depth: the nearer the light, the greater.
  assert.equal(pagedShadowRenderBeats([0, 0], 0, bits(0.75)), true)
  assert.equal(pagedShadowRenderBeats([0, 0], 0, bits(0.5)), false)
  assert.equal(pagedShadowRenderBeats([0, 0], 0, bits(0.25)), false)
  assert.equal(pagedShadowRenderBeats([0, 0], 0, bits(7)), true, 'clamped to one')
  assert.equal(pagedShadowRenderBeats([0, 0], 0, bits(-3)), false, 'clamped to zero')
  assert.equal(bits(7), bits(1))
  assert.ok(bits(0.25) < bits(0.5) && bits(0.5) < bits(0.75), 'the bits order as the depths do')
  // The static layer reads the slice it writes.
  assert.equal(pagedShadowRenderBeats([0, 0], 1, bits(0.3)), true)
  assert.equal(pagedShadowRenderBeats([0, 0], 1, bits(0.2)), false)
  // A window is its first page, the static layer's bit with the mip above it, and its extent.
  assert.deepEqual(
    [
      [0, 0, 0],
      [0, 1, 0],
      [0, 2, 0],
      [0, 3, 0],
    ].map(pagedShadowRenderSlice),
    [0, 1, 0, 1],
    'the layer, whatever the mip',
  )
  pagedShadowRenderJoin([0, 1, 0], [3, 4], bits(0.9))
  assert.deepEqual(joined, [[[3, 4], 1, bits(0.9)]], 'the word joins the layer’s slice')
})

test('a masked row is tested against the pool before its cutout in either raster', () => {
  const fragment = functionsOf(pagedShadowRenderRasterWgsl(LAYOUT), ['pagedShadowRenderFs'])
  assert.ok(fragment.indexOf('pagedShadowRenderBeats(') < fragment.indexOf('maskKeep('))
  const pixel = functionsOf(pagedShadowRenderSoftwareWgsl(LAYOUT), ['pixelKeeps'])
  assert.ok(pixel.indexOf('pagedShadowRenderBeats(') < pixel.indexOf('triCutout'))
})

test('at the draw distance’s limit an HLOD actor casts whole or not at all, by its own box and no other’s', () => {
  // Two actors of one model on the x axis, 20 m wide, their centres one metre either side of the limit.
  const LIMIT = 500,
    centres = [LIMIT - 1, LIMIT + 1]
  const rootBoxes = centres.flatMap((x) =>
    // The world box, the last words none: no reader of this test takes them.
    [x - 10, -10, -10, x + 10, 10, 10, ...new Array<number>(ROOT_BOX_DOUBLES - 6).fill(0)].map(
      (v) => [v, 0],
    ),
  )
  const names = [
    'pagedShadowRenderObject',
    'pagedShadowRenderOutsideDrawDistance',
    'outsideDrawDistances',
  ]
  const judge = (drawDistances: number, eye = 0) =>
    shaderRun<{
      pagedShadowRenderObject(w: number, own: number[], reach: number): number[]
      pagedShadowRenderOutsideDrawDistance(w: number, delta: number[]): boolean
    }>(CASTERS, names, {
      rootBoxes,
      params: {
        eye0: [eye, 0, 0, 0],
        eye1: [0, 0, 0, 0],
        drawDistances,
        viewDistanceScale: 1,
      },
      // A double is its value here, its low word none.
      dSub: (a: number[], b: number[]) => [a[0] - b[0], 0],
      doubleAsSingle: (d: number[]) => d[0],
      markOf: () => DRAW_DISTANCE_MARK,
      framesWord: (_w: number, word: number) => (word === DRAW_FAR_WORD ? f32Bits(LIMIT) : 0),
    })
  /** Whether each of three clusters across actor `w` — its near face, its centre, its far face — casts. */
  const casts = (w: number, run = judge(1)) =>
    [-10, 0, 10].map((dx) => {
      const own = [centres[w] + dx, 0, 0, 1]
      const object = run.pagedShadowRenderObject(w, own, 0)
      return !run.pagedShadowRenderOutsideDrawDistance(w, object.slice(0, 3))
    })
  assert.deepEqual(casts(0), [true, true, true], 'within: whole, its far face past the limit too')
  assert.deepEqual(casts(1), [false, false, false], 'past: whole, its near face within it too')
  assert.deepEqual(casts(1, judge(1, 2)), [true, true, true], 'the eye two metres nearer')
  assert.deepEqual(casts(1, judge(0)), [true, true, true], 'no caster takes a draw distance')
})
