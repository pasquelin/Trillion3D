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
