// The objects' undersides the blades read: drawn from below on the processor, a texel's lowest
// point and the outline read bilinearly within a texel, a thin object never lost, a tile cleared
// whole; sent once as the eye brings texels in and about what changed alone, nothing at an image
// where nothing did; read by the WGSL as by its twin.
import test from 'node:test'
import assert from 'node:assert/strict'
import { halton } from '../../../../../../math/src/sequence/halton.ts'
import { wgslModule } from '../../../../../../math/src/wgsl/assemble.ts'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import {
  ensureUndersideMap,
  followUnderside,
  releaseUndersideMap,
  releaseUndersideView,
  undersideBytes,
  type UndersideSet,
} from './underside.ts'
import {
  bladeUnderObject,
  bladeUnderObjectWgsl,
  edgeOf,
  UNDERSIDE_BLOCK_SIDE as R,
  UNDERSIDE_LEVELS as LEVELS,
  UNDERSIDE_SIDE as SIDE,
  UNDERSIDE_TEXEL as TEXEL,
  undersideBindings,
  undersidePlaceAt,
  undersidePlaceAtWgsl,
  undersideTileClears,
  undersideTileClearsWgsl,
} from './undersideWgsl.ts'
import { boxShape, IDENTITY, undersideDevice } from './underside.fixture.ts'
import type { UndersideShape } from './undersideRaster.ts'

const BYTES = LEVELS * (SIDE * SIDE * 5 + R * R * 4) + 16 * LEVELS + 16

/** A map of `shapes` drawn about the eye at `(x, z)` on a fake device. */
function mapOf(shapes: UndersideShape[], x = 0, z = 0) {
  const kit = undersideDevice(),
    gpu = {},
    terrain = {}
  const map = ensureUndersideMap(kit.device, terrain, gpu, true)
  const set = { revision: 1, shapes }
  followUnderside(map, x, z, set, IDENTITY, 1)
  const first = kit.take(map)
  const under = (px: number, pz: number, top: number) =>
    bladeUnderObject(kit.texels, map.origins, TEXEL, px, pz, top)
  return { ...kit, map, gpu, terrain, set, first, under }
}

/** Where along `from` to `to` (one axis, the other held) the outline begins to hold a root. */
function crossing(under: (t: number) => boolean, from: number, to: number) {
  for (let t = from; t <= to; t += 0.0005) if (under(t)) return t
  return Infinity
}

test('a slab clears a blade whose tip it comes under, its outline within a hundredth of a metre of its edge', () => {
  // A slab 0.3 m up, 0.2 m thick, from (1, 1) to (3, 2), an edge off the texels' borders.
  const { under } = mapOf([boxShape([1.013, 0.3, 1.04], [3.02, 0.5, 2.011])], 2, 1.5)
  assert.equal(under(2, 1.5, 0.4), true, 'a tip over its underside')
  assert.equal(under(2, 1.5, 0.29), false, 'a short blade under it')
  assert.equal(under(0.5, 1.5, 9), false, 'beside it')
  const x = crossing((t) => under(t, 1.5, 1), 0.9, 1.2)
  assert.ok(Math.abs(x - 1.013) < 0.01, `x edge at ${x}`)
  const z = crossing((t) => under(2, 2.2 - t + 2, 1), 2, 2.4)
  assert.ok(Math.abs(2.2 - z + 2 - 2.011) < 0.01, `z edge at ${2.2 - z + 2}`)
})

test('a high table keeps the grass under it; its legs, thinner than a texel, clear what holds them', () => {
  const leg = (x: number, z: number) => boxShape([x, 0, z], [x + 0.03, 0.72, z + 0.03])
  const { under } = mapOf(
    [
      boxShape([0, 0.72, 0], [1.2, 0.76, 0.8]),
      leg(0.05, 0.05),
      leg(1.12, 0.05),
      leg(0.05, 0.72),
      leg(1.12, 0.72),
    ],
    0.6,
    0.4,
  )
  assert.equal(under(0.6, 0.4, 0.5), false, 'a 0.5 m blade under a 0.72 m table')
  assert.equal(under(0.6, 0.4, 0.8), true, 'a taller one goes')
  for (const [x, z] of [
    [0.065, 0.065],
    [1.135, 0.065],
    [0.065, 0.735],
    [1.135, 0.735],
  ])
    assert.equal(under(x, z, 0.3), true, `the leg at ${x}, ${z}`)
  assert.equal(under(0.3, 0.065, 0.3), false, 'between two legs')
})

test('a tile whose every root lies under a flush slab is cleared whole, one across its edge is not', () => {
  const { under, texels, map } = mapOf([boxShape([-5, -0.2, -5], [5, 0.05, 5])])
  const clears = (lo: [number, number], hi: [number, number], low: number) =>
    undersideTileClears(texels, map.origins, TEXEL, lo, hi, low)
  assert.equal(clears([0, 0], [1, 1], 0), true)
  assert.equal(clears([4.5, 0], [5.5, 1], 0), false, 'across its edge')
  assert.equal(clears([0, 0], [1, 1], -0.5), false, 'roots below its underside')
  // Cleared whole, so every blade of it is cleared too.
  for (let k = 0; k < 200; k++) assert.equal(under(halton(k + 1, 2), halton(k + 1, 3), 0.001), true)
})

test('nothing is drawn nor sent at an image where nothing changed; a move draws about its boxes alone', () => {
  const rock = boxShape([0, 0, 0], [0.5, 0.4, 0.5])
  const { map, take, set, fake, first, under } = mapOf([rock])
  assert.equal(first.count, LEVELS * SIDE * SIDE, 'the first eye sends every level whole')
  const writes = fake.textureWrites.length
  followUnderside(map, 0, 0, set, IDENTITY, 1)
  followUnderside(map, 0.01, 0.01, { revision: 2, shapes: [rock] }, IDENTITY, 1)
  assert.equal(fake.textureWrites.length, writes, 'a still eye, the same shapes: nothing')
  const moved = boxShape([0, 0, 0], [0.5, 0.4, 0.5], [[1, 0, 0]])
  followUnderside(map, 0.01, 0.01, { revision: 3, shapes: [moved] }, IDENTITY, 1)
  const sent = take(map)
  assert.ok(sent.count > 0 && sent.count < 4000, `${sent.count} texels about the rock`)
  assert.equal(under(1.25, 0.25, 1), true, 'where it stands now')
  assert.equal(under(0.25, 0.25, 1), false, 'where it stood')
})

test('a step of the eye sends the texels it brings in, as a jump the levels whole, the same answers', () => {
  const shapes = [boxShape([2, 0, 2], [3, 0.4, 3]), boxShape([-40, 0, 10], [-30, 1, 12])]
  const kit = mapOf(shapes)
  // One texel of level 0 along x: its column alone at level 0.
  followUnderside(kit.map, TEXEL, 0, kit.set, IDENTITY, 1)
  assert.equal(kit.take(kit.map).count, SIDE, 'one column')
  // Every answer the same as a map drawn there at once.
  const fresh = mapOf(shapes, TEXEL, 0)
  for (let k = 0; k < 2000; k++) {
    const x = (halton(k + 3, 2) - 0.5) * 120,
      z = (halton(k + 3, 3) - 0.5) * 120,
      top = halton(k + 3, 5) * 1.2
    assert.equal(kit.under(x, z, top), fresh.under(x, z, top), `${x}, ${z}`)
  }
})

test('the WGSL reads the undersides as its twin does', () => {
  const { texels, map } = mapOf(
    [boxShape([1, 0.2, 1], [2.3, 0.6, 1.7]), boxShape([-4, -0.1, -4], [-0.5, 0.05, -0.5])],
    0.4,
    -0.2,
  )
  const origin = Array.from({ length: LEVELS }, (_, l) => [
    map.origins[2 * l],
    map.origins[2 * l + 1],
    0,
    0,
  ])
  const load = (texture: string, c: number[], layer: number) => {
    if (texture === 'blocks') return [texels.blocks[(layer * R + c[1]) * R + c[0]], 0, 0, 1]
    const at = (layer * SIDE + c[1]) * SIDE + c[0]
    return texture === 'heights'
      ? [texels.heights[at], 0, 0, 1]
      : [edgeOf(texels.edges[at]), 0, 0, 1]
  }
  const run = shaderRun<{
    bladeUnderObject(p: number[], top: number): boolean
    undersidePlaceAt(p: number[]): { cell: number[]; fraction: number[]; level: number }
    undersideTileClears(lo: number[], hi: number[], low: number): boolean
  }>(
    wgslModule(
      undersideBindings(0, 0),
      bladeUnderObjectWgsl,
      undersidePlaceAtWgsl,
      undersideTileClearsWgsl,
    ),
    ['bladeUnderObject', 'undersidePlaceAt', 'undersideTileClears'],
    {
      undersideBlock: { origin, texel: [TEXEL, 0, 0, 0] },
      undersideHeights: 'heights',
      undersideEdges: 'edges',
      undersideBlocks: 'blocks',
      textureLoad: load,
    },
  )
  let cleared = 0,
    tiles = 0
  for (let k = 0; k < 3000; k++) {
    const x = (halton(k + 7, 2) - 0.5) * 8,
      z = (halton(k + 7, 3) - 0.5) * 8,
      top = halton(k + 7, 5) - 0.2
    const twin = bladeUnderObject(texels, map.origins, TEXEL, x, z, top)
    assert.equal(run.bladeUnderObject([x, z], top), twin, `${x}, ${z}, ${top}`)
    if (twin) cleared++
    const place = run.undersidePlaceAt([x, z]),
      own = undersidePlaceAt(map.origins, TEXEL, x, z)
    assert.equal(place.level, own.level)
    assert.deepEqual(place.cell, [own.u, own.v])
    const lo: [number, number] = [x, z],
      hi: [number, number] = [x + 0.3, z + 0.3]
    const tile = undersideTileClears(texels, map.origins, TEXEL, lo, hi, top)
    assert.equal(run.undersideTileClears(lo, hi, top), tile)
    if (tile) tiles++
  }
  assert.ok(cleared > 100 && tiles > 10, `${cleared} blades, ${tiles} tiles cleared`)
})

test("a map is the view's, the terrain's and its auto's: found again, let go with the view, destroyed at once on a replaced device", () => {
  const { map, device, gpu, terrain, fake } = mapOf([])
  assert.equal(ensureUndersideMap(device, terrain, gpu, true), map)
  const clearOnly = ensureUndersideMap(device, terrain, gpu, false)
  assert.notEqual(clearOnly, map)
  assert.equal(undersideBytes(gpu), 2 * BYTES)
  const next = undersideDevice()
  const made = ensureUndersideMap(next.device, terrain, gpu, true)
  assert.notEqual(made, map)
  for (const resource of [map.heights, map.edges, map.blocks, map.block])
    assert.ok(fake.destroyed.includes(resource as never), resource.label)
  assert.equal(releaseUndersideMap(terrain, gpu), true)
  assert.equal(releaseUndersideMap(terrain, gpu), false)
  ensureUndersideMap(next.device, terrain, gpu, true)
  assert.equal(releaseUndersideView(gpu), true)
  assert.equal(undersideBytes(gpu), 0)
})

test('a terrain moved draws every level anew, in its local metres', () => {
  const kit = mapOf([boxShape([1, 0, 1], [2, 0.5, 2])])
  const moved = Float64Array.from(IDENTITY)
  moved[12] = 1
  followUnderside(kit.map, 0, 0, kit.set as UndersideSet, moved, 2)
  assert.equal(kit.take(kit.map).count, LEVELS * SIDE * SIDE)
  // The rock at world x 1 to 2 now lies at the terrain's local 0 to 1.
  assert.equal(kit.under(0.5, 1.5, 1), true)
  assert.equal(kit.under(1.5, 1.5, 1), false)
})
