// The undersides' map of a view (`underside.ts`): found again, let go with the view, redrawn anew when its
// terrain moves; a drag drawn over the images a chunk at most an image; a texel not drawn yet read at the
// next level that knows it.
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
} from './undersideWgsl.ts'
import { boxShape, eyeAt, IDENTITY, terrainOf, undersideDevice } from './underside.fixture.ts'
import { mapOf, rocks } from './undersideMap.fixture.ts'

const BYTES = LEVELS * (SIDE * SIDE * 5 + R * R * 4) + 16 * LEVELS + 16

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
