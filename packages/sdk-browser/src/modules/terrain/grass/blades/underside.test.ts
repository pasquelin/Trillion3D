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
  undersidePending,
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
import { boxShape, eyeAt, IDENTITY, terrainOf, undersideDevice } from './underside.fixture.ts'
import type { UndersideShape } from './undersideRaster.ts'

const BYTES = LEVELS * (SIDE * SIDE * 5 + R * R * 4) + 16 * LEVELS + 16

/** A map of `shapes` drawn about the eye at `(x, z)` on a fake device. */
function mapOf(shapes: UndersideShape[], x = 0, z = 0) {
  const kit = undersideDevice(),
    gpu = {},
    terrain = {}
  const map = ensureUndersideMap(kit.device, terrain, gpu, true)
  const set = { revision: 1, shapes }
  followUnderside(map, eyeAt(x, z), set, terrainOf(IDENTITY), 1, Infinity)
  const first = kit.take(map)
  const under = (px: number, pz: number, top: number) =>
    bladeUnderObject(kit.texels, map.origins, TEXEL, px, pz, top, 0)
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
  followUnderside(map, eyeAt(0, 0), set, terrainOf(IDENTITY), 1, Infinity)
  followUnderside(
    map,
    eyeAt(0.01, 0.01),
    { revision: 2, shapes: [rock] },
    terrainOf(IDENTITY),
    1,
    Infinity,
  )
  assert.equal(fake.textureWrites.length, writes, 'a still eye, the same shapes: nothing')
  const moved = boxShape([0, 0, 0], [0.5, 0.4, 0.5], [[1, 0, 0]])
  followUnderside(
    map,
    eyeAt(0.01, 0.01),
    { revision: 3, shapes: [moved] },
    terrainOf(IDENTITY),
    1,
    Infinity,
  )
  const sent = take(map)
  assert.ok(sent.count > 0 && sent.count < 4000, `${sent.count} texels about the rock`)
  assert.equal(under(1.25, 0.25, 1), true, 'where it stands now')
  assert.equal(under(0.25, 0.25, 1), false, 'where it stood')
})

test('a step of the eye sends the texels it brings in, as a jump the levels whole, the same answers', () => {
  const shapes = [boxShape([2, 0, 2], [3, 0.4, 3]), boxShape([-40, 0, 10], [-30, 1, 12])]
  const kit = mapOf(shapes)
  // One texel of level 0 along x: within its lag, nothing.
  followUnderside(kit.map, eyeAt(TEXEL, 0), kit.set, terrainOf(IDENTITY), 1, Infinity)
  assert.equal(kit.take(kit.map).count, 0, 'within the lag')
  // Two: its two columns alone at level 0.
  followUnderside(kit.map, eyeAt(2 * TEXEL, 0), kit.set, terrainOf(IDENTITY), 1, Infinity)
  assert.equal(kit.take(kit.map).count, 2 * SIDE, 'two columns')
  // Every answer the same as a map drawn there at once.
  const fresh = mapOf(shapes, 2 * TEXEL, 0)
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
    bladeUnderObject(p: number[], root: number, height: number): boolean
    undersidePlaceAt(
      p: number[],
      first: number,
    ): { cell: number[]; fraction: number[]; level: number }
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
      undersideBlock: { origin, texel: [TEXEL, 1, 0, 0] },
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
    const twin = bladeUnderObject(texels, map.origins, TEXEL, x, z, top - 0.1, 0.1)
    assert.equal(run.bladeUnderObject([x, z], top - 0.1, 0.1), twin, `${x}, ${z}, ${top}`)
    if (twin) cleared++
    const place = run.undersidePlaceAt([x, z], 0),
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
  followUnderside(kit.map, eyeAt(0, 0), kit.set as UndersideSet, terrainOf(moved), 2, Infinity)
  assert.equal(kit.take(kit.map).count, LEVELS * SIDE * SIDE)
  // The rock at world x 1 to 2 now lies at the terrain's local 0 to 1.
  assert.equal(kit.under(0.5, 1.5, 1), true)
  assert.equal(kit.under(1.5, 1.5, 1), false)
})

/** Rocks strewn about the eye, `count` of them, a sphere of 24² quads each. */
function rocks(count: number) {
  const shapes: UndersideShape[] = []
  for (let k = 0; k < count; k++) {
    const r = 0.4 + (k % 5) * 0.3,
      x = ((k * 37) % 60) - 30,
      z = ((k * 53) % 60) - 30,
      n = 24
    const positions: number[] = [],
      indices: number[] = []
    for (let i = 0; i <= n; i++)
      for (let j = 0; j <= n; j++) {
        const t = (Math.PI * i) / n,
          f = (2 * Math.PI * j) / n
        positions.push(
          r * Math.sin(t) * Math.cos(f),
          r * Math.cos(t) * 0.6,
          r * Math.sin(t) * Math.sin(f),
        )
      }
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const a = i * (n + 1) + j,
          b = a + n + 1
        indices.push(a, b, a + 1, a + 1, b, b + 1)
      }
    shapes.push({
      positions: Float32Array.from(positions),
      indices: Uint32Array.from(indices),
      box: Float64Array.from([-r, -0.6 * r, -r, r, 0.6 * r, r]),
      placements: Float64Array.from([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 0, z, 1]),
      count: 1,
    })
  }
  return shapes
}

test('a drag is drawn over the images, a chunk at most an image, the finest level and the nearest the eye first, the map never clearing where no object stands', () => {
  const shapes = rocks(60)
  const kit = mapOf(shapes, 0, 0)
  // The rock nearest the eye dragged 0.4 m along x.
  const k = shapes.findIndex((s) => Math.hypot(s.placements[12], s.placements[14]) < 6)
  const dragged = shapes.slice(),
    from = shapes[k]
  const placements = Float64Array.from(from.placements)
  placements[12] += 0.4
  dragged[k] = { ...from, placements }
  const set = { revision: 2, shapes: dragged }
  const fresh = mapOf(dragged, 0, 0)
  const points = Array.from({ length: 3000 }, (_, p) => [
    placements[12] + (halton(p + 1, 2) - 0.5) * 4,
    placements[14] + (halton(p + 1, 3) - 0.5) * 4,
    halton(p + 1, 5) * 1.5 - 0.3,
  ])
  let images = 0
  do {
    followUnderside(kit.map, eyeAt(0, 0), set, terrainOf(IDENTITY), 1, 0)
    const sent = kit.take(kit.map)
    images++
    assert.ok(sent.count <= 32 * 32, `${sent.count} texels drawn at one image`)
    for (const [x, z, top] of points)
      if (kit.under(x, z, top))
        assert.equal(
          fresh.under(x, z, top),
          true,
          `a hole where nothing stands at ${x}, ${z}, ${top}, image ${images}, level ${JSON.stringify(undersidePlaceAt(kit.map.origins, TEXEL, x, z))}`,
        )
  } while (undersidePending(kit.map))
  assert.ok(images > 2, `${images} images`)
  for (const [x, z, top] of points) assert.equal(kit.under(x, z, top), fresh.under(x, z, top))
})

test('an eye shaking about a texel border moves no window: a point near a window edge reads the same level from one image to the next', () => {
  const shapes = [boxShape([7.93, 0, -1], [7.945, 0.5, 1])]
  const kit = mapOf(shapes, 0.001, 0)
  const origins = Array.from(kit.map.origins)
  // Blades near the edge of level 0's window, about a rail thinner than a texel.
  const answers = new Set<string>()
  for (let image = 0; image < 20; image++) {
    const x = image % 2 ? -0.001 : 0.001
    followUnderside(kit.map, eyeAt(x, 0), kit.set, terrainOf(IDENTITY), 1, Infinity)
    kit.take(kit.map)
    assert.deepEqual(Array.from(kit.map.origins), origins, `image ${image}`)
    const row: boolean[] = []
    for (let t = 7.8; t < 8.1; t += 0.002) row.push(kit.under(t, 0.3, 1))
    answers.add(row.join())
  }
  assert.equal(answers.size, 1)
})

test('a texel not drawn yet is read at the next level that knows it, by the WGSL as by its twin', () => {
  const shapes = rocks(60)
  const kit = undersideDevice(),
    map = ensureUndersideMap(kit.device, {}, {}, true),
    set = { revision: 1, shapes }
  followUnderside(map, eyeAt(0, 0), set, terrainOf(IDENTITY), 1, Infinity)
  // A step of 3 m along x, one chunk drawn: the columns level 0 brings in unknown, read at level 1.
  followUnderside(map, eyeAt(3, 0), set, terrainOf(IDENTITY), 1, 0)
  kit.take(map)
  const { texels } = kit
  const origin = Array.from({ length: LEVELS }, (_, l) => [
    map.origins[2 * l],
    map.origins[2 * l + 1],
    0,
    0,
  ])
  const load = (texture: string, c: number[], layer: number) => {
    const at = (layer * SIDE + c[1]) * SIDE + c[0]
    return texture === 'heights'
      ? [texels.heights[at], 0, 0, 1]
      : [edgeOf(texels.edges[at]), 0, 0, 1]
  }
  const run = shaderRun<{ bladeUnderObject(p: number[], root: number, height: number): boolean }>(
    wgslModule(undersideBindings(0, 0), bladeUnderObjectWgsl),
    ['bladeUnderObject'],
    {
      undersideBlock: { origin, texel: [TEXEL, 1, 0, 0] },
      undersideHeights: 'heights',
      undersideEdges: 'edges',
      undersideBlocks: 'blocks',
      textureLoad: load,
    },
  )
  let cleared = 0,
    coarse = 0
  for (let k = 0; k < 3000; k++) {
    const x = 5 + halton(k + 7, 2) * 6,
      z = (halton(k + 7, 3) - 0.5) * 16
    const twin = bladeUnderObject(texels, map.origins, TEXEL, x, z, 0, 0.5)
    assert.equal(run.bladeUnderObject([x, z], 0, 0.5), twin, `${x}, ${z}`)
    if (twin) {
      cleared++
      if (undersidePlaceAt(map.origins, TEXEL, x, z).level === 0) {
        const p = undersidePlaceAt(map.origins, TEXEL, x, z)
        if (texels.edges[(p.v & (SIDE - 1)) * SIDE + (p.u & (SIDE - 1))] === 0) coarse++
      }
    }
  }
  assert.ok(cleared > 20 && coarse > 0, `${cleared} cleared, ${coarse} read past level 0`)
})

// An object whose shape changes at every image — a new shape each — gives no chunk up: the chunk
// begun is drawn whole, what went forgotten again after it, and the others drawn in turn: a rock
// that came beside it is cleared, though the changing one is nearer the eye.
test('an object changed at every image starves no other: the chunk begun drawn whole, the others in turn', () => {
  // A rock of 1 152 triangles at (-30, -30), drawn 32 triangles an image (budget 0).
  const [rock] = rocks(1)
  const kit = mapOf([rock!], -30, -30)
  const slab = boxShape([-27.5, 0.3, -30.5], [-26.5, 0.5, -29.5])
  let cleared = -1
  for (let image = 0; image < 400 && cleared < 0; image++) {
    const placements = Float64Array.from(rock!.placements)
    placements[12] += 0.001 * (image % 2)
    const set = { revision: 2 + image, shapes: [{ ...rock!, placements }, slab] }
    followUnderside(kit.map, eyeAt(-30, -30), set, terrainOf(IDENTITY), 1, 0)
    kit.take(kit.map)
    if (kit.under(-27, -30, 1)) cleared = image
  }
  assert.ok(cleared >= 0, 'the slab beside the changing rock never cleared')
})

// A set's shapes that went are held no longer once it is taken; nor any when the terrain moves.
test('the shapes that went are let go with the set that dropped them', () => {
  const [a, b] = rocks(2)
  const kit = mapOf([a!, b!], 0, 0)
  followUnderside(kit.map, eyeAt(0, 0), { revision: 2, shapes: [a!] }, terrainOf(IDENTITY), 1, 0)
  assert.equal(kit.map.spare.size, 0, 'the spare holds no shape gone')
  assert.deepEqual([...kit.map.held.keys()], [a])
  const moved = Float64Array.from(IDENTITY)
  moved[12] = 1
  followUnderside(kit.map, eyeAt(0, 0), { revision: 3, shapes: [a!] }, terrainOf(moved), 2, 0)
  assert.equal(kit.map.spare.size, 0)
})

/** The boxes `map` sent since its image began (`sentBoxes`, its first `sentCount`), each
 *  `[x0, z0, x1, z1]` in the terrain's local metres. */
const sentOf = (map: { sentBoxes: Float64Array; sentCount: number }) =>
  Array.from({ length: map.sentCount }, (_, k) => [...map.sentBoxes.subarray(4 * k, 4 * k + 4)])
/** Whether a box of `boxes` holds the point `(x, z)`. */
const holds = (boxes: number[][], x: number, z: number) =>
  boxes.some(([x0, z0, x1, z1]) => x >= x0! && x <= x1! && z >= z0! && z <= z1!)

// The map tells what it sent since its image began: one send more each, and the boxes they cover
// in the terrain's local metres, a reader's own drawn again over them alone.
test('the map counts its sends and the boxes they cover since its image began', () => {
  const kit = mapOf([boxShape([1, 0.3, 1], [2, 0.5, 2])], 0, 0)
  const map = kit.map
  followUnderside(map, eyeAt(0, 0), kit.set, terrainOf(IDENTITY), 1, Infinity, 1)
  assert.equal(map.sends, map.sentFrom, 'nothing sent at a still image')
  assert.equal(map.sentCount, 0, 'no box')
  const set = { revision: 2, shapes: [boxShape([5, 0.3, 1], [6, 0.5, 2])] }
  followUnderside(map, eyeAt(0, 0), set, terrainOf(IDENTITY), 1, Infinity, 2)
  assert.ok(map.sends > map.sentFrom, 'a shape came and went: sent')
  const boxes = sentOf(map)
  // Both the box gone and the one come, at the coarsest level that holds them, within its texels.
  assert.ok(holds(boxes, 1.5, 1.5) && holds(boxes, 5.5, 1.5), `${boxes}`)
  for (const [x0, , x1] of boxes) assert.ok(x1! - x0! < 64, `${boxes}`)
})

// A terrain moved while a chunk was drawn, an object gone from under it meanwhile: the chunk given
// up with what it was to forget, in the old frame — none of it laid over the next chunk.
test('a terrain moved under a chunk being drawn forgets nothing of it in the new frame', () => {
  const [rock] = rocks(1)
  const slab = boxShape([-29.2, 0.3, -30.3], [-28.6, 0.5, -29.7])
  const kit = mapOf([rock!, slab], -30, -30)
  const moving = (dx: number, revision: number) => {
    const placements = Float64Array.from(rock!.placements)
    placements[12] += dx
    return { revision, shapes: [{ ...rock!, placements }, slab] }
  }
  // A chunk begun about the rock, then the rock gone from where it was while it is drawn.
  followUnderside(kit.map, eyeAt(-30, -30), moving(0.02, 2), terrainOf(IDENTITY), 1, 0)
  const last = moving(0.04, 3)
  followUnderside(kit.map, eyeAt(-30, -30), last, terrainOf(IDENTITY), 1, 0)
  // The terrain moved half a metre along x: drawn whole again.
  const world = Float64Array.from(IDENTITY)
  world[12] = 0.5
  followUnderside(kit.map, eyeAt(-30, -30), last, terrainOf(world), 2, Infinity)
  const fresh = undersideDevice(),
    map = ensureUndersideMap(fresh.device, {}, {}, true)
  followUnderside(map, eyeAt(-30, -30), last, terrainOf(world), 2, Infinity)
  // Every texel known as a map drawn anew knows it: none forgotten by the chunk given up.
  let unknown = 0
  for (let t = 0; t < map.mirrorEdges.length; t++)
    if ((kit.map.mirrorEdges[t] === 0) !== (map.mirrorEdges[t] === 0)) unknown++
  assert.equal(unknown, 0, `${unknown} texels known otherwise`)
})

// The finest level first, always: the fair turn of the slots drawn lately is kept within a level,
// never handing a coarser level a chunk while a finer one waits.
test('a chunk is never taken at a coarser level while a finer one has texels left', () => {
  const [rock] = rocks(1)
  const kit = mapOf([rock!], -30, -30)
  const perLevel = kit.map.pending.length / 4 / LEVELS
  const finest = () => {
    const pending = kit.map.pending
    for (let slot = 0; slot < pending.length / 4; slot++)
      if (pending[4 * slot]! < pending[4 * slot + 2]!) return Math.floor(slot / perLevel)
    return LEVELS
  }
  for (let image = 0; image < 300; image++) {
    const placements = Float64Array.from(rock!.placements)
    placements[12] += 0.001 * (image % 2)
    const takes = kit.map.takes
    followUnderside(
      kit.map,
      eyeAt(-30, -30),
      { revision: 2 + image, shapes: [{ ...rock!, placements }] },
      terrainOf(IDENTITY),
      1,
      0,
    )
    // A chunk begun at this image, the last: the finest level that waits holds it.
    if (kit.map.takes !== takes && kit.map.drawing >= 0)
      assert.ok(kit.map.drawing <= finest(), `image ${image}: level ${kit.map.drawing} begun`)
  }
})

// What a map sent at an image covers the windows it left too, and says which image it is of.
test("a level's window jumped: the windows left and come in boxes of their own, never the band between, of its own image", () => {
  const kit = mapOf([boxShape([1, 0.3, 1], [2, 0.5, 2])], 0, 0)
  followUnderside(kit.map, eyeAt(5000, 5000), kit.set, terrainOf(IDENTITY), 1, Infinity, 7)
  const boxes = sentOf(kit.map)
  assert.ok(holds(boxes, 5000, 5000), `the windows come: ${boxes}`)
  assert.ok(holds(boxes, 1, 1), `the windows left: ${boxes}`)
  assert.ok(!holds(boxes, 2500, 2500), `the band between not: ${boxes}`)
  assert.equal(kit.map.sentImage, 7)
  // The next image begins with none.
  followUnderside(kit.map, eyeAt(5000, 5000), kit.set, terrainOf(IDENTITY), 1, Infinity, 8)
  assert.equal(kit.map.sentCount, 0)
})

test('the coarse levels a move slides tell their strips sent, never the window they lie along', () => {
  // A leap of 600 m: the fine levels jump, the two coarsest slide.
  const kit = mapOf([boxShape([1, 0.3, 1], [2, 0.5, 2])], 0, 0)
  followUnderside(kit.map, eyeAt(600, 600), kit.set, terrainOf(IDENTITY), 1, Infinity, 7)
  const leap = sentOf(kit.map)
  assert.ok(leap.length > 0)
  assert.ok(!holds(leap, 300, 300), `the band between not: ${leap}`)
  // A walk of a texel of the coarsest level (8 m) and some: every level slides, a strip or a band
  // a step wide each, none the 2 km window whole.
  const walk = mapOf([boxShape([1, 0.3, 1], [2, 0.5, 2])], 0, 0)
  followUnderside(walk.map, eyeAt(17, 0), walk.set, terrainOf(IDENTITY), 1, Infinity, 7)
  const steps = sentOf(walk.map)
  assert.ok(steps.length > 0)
  for (const [x0, z0, x1, z1] of steps)
    assert.ok(Math.min(x1! - x0!, z1! - z0!) < 64, `a strip or a band: ${[x0, z0, x1, z1]}`)
  assert.ok(!holds(steps, 500, 500), `the window along them not: ${steps}`)
})

test('a terrain whose world version moves at the same matrix forgets nothing: nothing sent, nothing pending', () => {
  const kit = mapOf([boxShape([1, 0.3, 1], [2, 0.5, 2])], 0, 0)
  assert.equal(undersidePending(kit.map), false, 'drawn whole')
  // Its node worked again: a version more, the same matrix.
  for (let version = 2; version < 6; version++) {
    followUnderside(kit.map, eyeAt(0, 0), kit.set, terrainOf(IDENTITY), version, Infinity, version)
    assert.equal(kit.map.sends, kit.map.sentFrom, `nothing sent at version ${version}`)
    assert.equal(undersidePending(kit.map), false, `nothing pending at version ${version}`)
  }
  // Moved: forgotten and drawn anew.
  const moved = Array.from(IDENTITY)
  moved[12] = 3
  followUnderside(kit.map, eyeAt(0, 0), kit.set, terrainOf(moved), 9, 0, 9)
  assert.ok(kit.map.sends > kit.map.sentFrom, 'a moved terrain forgets its levels')
})
