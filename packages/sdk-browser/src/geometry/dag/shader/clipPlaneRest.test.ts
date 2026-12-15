// The cut's cull by a view's plane (`clipPlaneWgsl.ts`): a planar mirror's view (`CLIP_PLANE_RESTING`) culls what
// lies wholly behind its plane or rests on it, within a millimetre (`CLIP_PLANE_REST_METRES`) — the slab under a mirror
// whose top is the plane, whose underside would fill the mirrored image —; any other view culls what lies wholly behind
// it alone, a section's face lying on its plane kept; each keeps what stands above it or crosses it, and hands what
// crosses it to the hardware raster only where its raster cuts at its plane (`CLIP_PLANE_RASTER`); a view with no
// plane culls nothing. One text for all, the view's flags apart from the culls turned off (`clipFlags`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { CLIP_PLANE_REST_METRES, DAG_CLIP_PLANE_WGSL } from './clipPlaneWgsl.ts'
import { CLIP_PLANE_RASTER, CLIP_PLANE_RESTING, CULL_CLIP_PLANE_OFF } from './viewsWgsl.ts'
import { OCCLUSION_TWO_PASS } from './occlusionWgsl.ts'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../../materials/texture/shaderRunMatrix.fixture.ts'

/** The plane `y = -1` facing up, as the cut holds it: `dot(xyz, p) + w` at least 0 is kept. */
const MIRROR = [0, 1, 0, 1]

/** The cut's plane for a placement at the render frame's origin, unscaled, and the view's `plane`, its raster cutting
 *  at it where `rasterClips`, a planar mirror's where `mirror`. */
function cull(plane: number[], rasterClips = false, mirror = true) {
  const view = {
    clipPlane: plane,
    occlusion: OCCLUSION_TWO_PASS,
    cullOff: 0,
    clipFlags: (rasterClips ? CLIP_PLANE_RASTER : 0) | (mirror ? CLIP_PLANE_RESTING : 0),
  }
  return shaderRun<{
    outsideClipPlane(w: number, lo: number[], hi: number[]): boolean
    outsideGroupClipPlane(t: number, lo: number[], hi: number[]): boolean
    straddlesClipPlane(w: number, c: number[], e: number[]): boolean
  }>(DAG_CLIP_PLANE_WGSL, ['outsideClipPlane', 'outsideGroupClipPlane', 'straddlesClipPlane'], {
    cutView: view,
    OCCLUSION_TWO_PASS,
    CULL_CLIP_PLANE_OFF,
    CLIP_PLANE_RASTER,
    CLIP_PLANE_RESTING,
    TREE_GROUP: 1,
    cullOff: (bit: number) => (view.cullOff & bit) !== 0,
    placedPlane: (_w: number, p: number[]) => p,
    placed: () => {},
    placedT: new Mat([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
    treeWord: () => 1,
  })
}

/** A slab 20 m square, `top` its top and 0.2 m deep. */
const slab = (top: number) => [
  [-10, top - 0.2, -10],
  [10, top, 10],
]

test('a slab whose top is the mirror’s plane, or within a millimetre above it, is culled at every level', () => {
  const kernel = cull(MIRROR)
  for (const top of [-1, -1 + CLIP_PLANE_REST_METRES / 2, -1.5]) {
    const [lo, hi] = slab(top)
    assert.equal(kernel.outsideClipPlane(3, lo!, hi!), true, `top at ${top}`)
    assert.equal(kernel.outsideGroupClipPlane(5, lo!, hi!), true, `group, top at ${top}`)
  }
})

test('a slab above the plane, and a shape that crosses it, are kept', () => {
  const kernel = cull(MIRROR)
  const above = slab(-1 + 2 * CLIP_PLANE_REST_METRES)
  assert.equal(kernel.outsideClipPlane(3, above[0]!, above[1]!), false, 'a hair above the margin')
  const card = [
    [0.37, -0.9, 0],
    [1.87, 0.9, 0.01],
  ]
  assert.equal(kernel.outsideClipPlane(3, card[0]!, card[1]!), false, 'the card above the mirror')
  const pillar = [
    [-0.5, -3, -0.5],
    [0.5, 2, 0.5],
  ]
  assert.equal(kernel.outsideClipPlane(3, pillar[0]!, pillar[1]!), false, 'a pillar crossing it')
})

test('without the raster’s clip nothing is handed to the hardware raster for the plane; with it, a shape that crosses it is', () => {
  const centre = [0, -0.5, 0],
    half = [0.5, 2.5, 0.5]
  assert.equal(cull(MIRROR).straddlesClipPlane(3, centre, half), false)
  assert.equal(cull(MIRROR, true).straddlesClipPlane(3, centre, half), true)
  assert.equal(cull([0, 0, 0, 0], true).straddlesClipPlane(3, centre, half), false, 'no plane')
})

test('a view with no plane culls nothing', () => {
  const kernel = cull([0, 0, 0, 0])
  for (const top of [-1, -1.5, 3]) {
    const [lo, hi] = slab(top)
    assert.equal(kernel.outsideClipPlane(3, lo!, hi!), false)
    assert.equal(kernel.outsideGroupClipPlane(5, lo!, hi!), false)
  }
})

test('outside a mirror’s view a face lying on the plane is kept, what lies wholly behind it culled', () => {
  const kernel = cull(MIRROR, false, false)
  for (const top of [-1, -1 + CLIP_PLANE_REST_METRES / 2]) {
    const [lo, hi] = slab(top)
    assert.equal(kernel.outsideClipPlane(3, lo!, hi!), false, `top at ${top}: on the plane, kept`)
    assert.equal(kernel.outsideGroupClipPlane(5, lo!, hi!), false, `group, top at ${top}`)
  }
  const [lo, hi] = slab(-1.5)
  assert.equal(kernel.outsideClipPlane(3, lo!, hi!), true, 'wholly behind it: culled')
})
