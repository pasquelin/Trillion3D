// The ground clipmap the GPU's grass reads: each level's texels the terrain's samples one in 2^l
// — height, the layer's weight (none off the terrain), the hole as the mesh leaves it out, the
// block's most weight —, sent once as the eye brings them in (only those, toric), the texels a write
// changed sent again, nothing at a still eye; read at a point (`groundAt`, its WGSL and its twin
// alike) as the CPU's grass reads the terrain (`../grassBuild.ts`): the same height, normal, weight
// and holes.
import test from 'node:test'
import assert from 'node:assert/strict'
import { halton } from '../../../../../../math/src/sequence/halton.ts'
import { lcgFractions } from '../../../../../../math/src/sequence/random.ts'
import { wgslModule } from '../../../../../../math/src/wgsl/assemble.ts'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import type { Material } from '../../../../../../sdk-core/src/world/material/index.ts'
import type { Object3D } from '../../../../../../sdk-core/src/world/object/object3d.ts'
import { setComponent, writeHeights, writeHoles, writeWeights } from '../../edits.ts'
import { terrainState } from '../../state.ts'
import { terrainGrid } from '../../grid.ts'
import { terrainSamples, type TerrainSamples } from '../../samples.ts'
import { growPiece, type GrassPiece } from '../grassBuild.ts'
import type { CheckedVariety } from '../grassOptions.ts'
import {
  ensureGroundClipmap,
  followEye,
  followWrites,
  groundClipmapBytes,
  releaseGroundClipmap,
  releaseGroundClipmapView,
  type GroundClipmap,
} from './groundClipmap.ts'
import {
  GROUND_CLIPMAP_LEVELS as LEVELS,
  GROUND_CLIPMAP_SIDE as SIDE,
  groundAt,
  groundAtWgsl,
  groundBlockMax,
  groundBlockMaxAt,
  groundBlockMaxAtWgsl,
  groundBlockMaxWgsl,
  groundBlockRange,
  groundBlockRangeWgsl,
  groundClipmapBindings,
  groundRangesBinding,
  groundPlaceAt,
  groundPlaceAtWgsl,
  type GroundSample,
  type GroundTexels,
} from './groundClipmapWgsl.ts'
import { clipmapDevice, hillsTerrain } from './groundClipmap.fixture.ts'

const LAYER = 1

/** Whether component `rank` is drawn, as a test's terrain says: every one unless told. */
type Drawn = (rank: number) => boolean
const allDrawn: Drawn = () => true

/** The height texel `(u, v)` of level `l` should hold: the nearest sample's. */
function expectedHeight(data: TerrainSamples, l: number, u: number, v: number) {
  const { samplesX: sx, samplesZ: sz } = data.grid,
    size = 2 ** l
  return data.heights[
    Math.min(Math.max(v * size, 0), sz - 1) * sx + Math.min(Math.max(u * size, 0), sx - 1)
  ]
}

/** What texel `(u, v)` of level `l` should hold, read from the terrain anew: its height, weight
 *  byte, hole byte, block's most weight byte and height layer's weight byte (`heightLayer`, 255
 *  for none), the components `drawn` says drawn alone solid. */
function expectedTexel(
  data: TerrainSamples,
  l: number,
  u: number,
  v: number,
  heightLayer: number | null = null,
  drawn = allDrawn,
) {
  const { samplesX: sx, samplesZ: sz } = data.grid,
    size = 2 ** l
  const on = (i: number, j: number) => i >= 0 && j >= 0 && i < sx && j < sz
  const weight = (x: number, y: number, layer = LAYER) =>
    on(x * size, y * size) ? data.weights[(y * size * sx + x * size) * 2 + layer] : 0
  const i = u * size,
    j = v * size
  const height = expectedHeight(data, l, u, v)
  let hole = 0
  if (on(i, j)) {
    const qi = Math.min(i, sx - 1 - size),
      qj = Math.min(j, sz - 1 - size),
      { grain, componentsX } = data.grid
    // A quad of an absent component is a hole: nothing drawn there, no grass.
    const rank = Math.floor(qj / grain) * componentsX + Math.floor(qi / grain)
    let solid = data.present[rank] === 1 && drawn(rank)
    if (solid) {
      solid = false
      for (let b = 0; b < size; b++)
        for (let a = 0; a < size; a++) if (!data.holes[(qj + b) * (sx - 1) + qi + a]) solid = true
    }
    hole = solid ? 0 : 255
  }
  const bu = Math.floor(u / 4) * 4,
    bv = Math.floor(v / 4) * 4
  let most = 0
  for (let y = bv; y <= bv + 4; y++)
    for (let x = bu; x <= bu + 4; x++) most = Math.max(most, weight(x, y))
  const heightWeight = heightLayer === null ? 255 : weight(u, v, heightLayer)
  return [height, weight(u, v), hole, most, heightWeight]
}

/** Every texel of every level's window of `clip` in `texels` as the terrain says, the components
 *  `drawn` says drawn alone solid; and the range of every block the window meets, the least and
 *  most height of its texels and the row and column past them. */
function assertWindows(
  clip: GroundClipmap,
  texels: GroundTexels,
  data: TerrainSamples,
  drawn = allDrawn,
) {
  for (let l = 0; l < LEVELS; l++) {
    const ox = clip.origins[2 * l],
      oz = clip.origins[2 * l + 1]
    for (let v = oz; v < oz + SIDE; v++)
      for (let u = ox; u < ox + SIDE; u++) {
        const at = (l * SIDE + (v & (SIDE - 1))) * SIDE + (u & (SIDE - 1))
        const want = expectedTexel(data, l, u, v, clip.heightLayer, drawn)
        const got = [texels.heights[at], ...texels.words.subarray(4 * at, 4 * at + 4)]
        if (got.some((g, k) => g !== want[k]))
          assert.deepEqual(got, want, `level ${l} texel ${u}, ${v}`)
      }
    for (let bv = Math.floor(oz / 4); bv <= Math.floor((oz + SIDE - 1) / 4); bv++)
      for (let bu = Math.floor(ox / 4); bu <= Math.floor((ox + SIDE - 1) / 4); bu++) {
        let low = Infinity,
          high = -Infinity
        for (let v = 4 * bv; v <= 4 * bv + 4; v++)
          for (let u = 4 * bu; u <= 4 * bu + 4; u++) {
            const h = Math.fround(expectedHeight(data, l, u, v))
            low = Math.min(low, h)
            high = Math.max(high, h)
          }
        const got = groundBlockRange(texels, bu, bv, l)
        if (got[0] !== low || got[1] !== high)
          assert.deepEqual(got, [low, high], `level ${l} block ${bu}, ${bv}`)
      }
  }
}

/** The texels of each level's window at `after` that its window at `before` did not hold, as
 *  `level,x,y` in its layer. */
function entered(before: Int32Array, after: Int32Array) {
  const keys = new Set<string>()
  for (let l = 0; l < LEVELS; l++)
    for (let v = after[2 * l + 1]; v < after[2 * l + 1] + SIDE; v++)
      for (let u = after[2 * l]; u < after[2 * l] + SIDE; u++) {
        const held =
          u >= before[2 * l] &&
          u < before[2 * l] + SIDE &&
          v >= before[2 * l + 1] &&
          v < before[2 * l + 1] + SIDE
        if (!held) keys.add(`${l},${u & (SIDE - 1)},${v & (SIDE - 1)}`)
      }
  return keys
}

/** A clipmap of the hills' grass layer, its texels and its device, after a first eye at `(x, z)`. */
function clipmapAt(x = 24, z = 24, data = hillsTerrain()) {
  const kit = clipmapDevice(),
    gpu = {}
  const clip = ensureGroundClipmap(kit.device, data, LAYER, gpu)
  followEye(clip, x, z)
  return { ...kit, clip, data, gpu, first: kit.take(clip) }
}

test('a first eye sends each level whole, once a texel, as the terrain holds it', () => {
  const { clip, texels, data, first, fake } = clipmapAt()
  assert.equal(first.count, LEVELS * SIDE * SIDE)
  assert.equal(first.written.size, LEVELS * SIDE * SIDE)
  assertWindows(clip, texels, data)
  // Each level's window centred on the eye's texel; the block written once, with the origins.
  for (let l = 0; l < LEVELS; l++)
    assert.deepEqual(
      [...clip.origins.subarray(2 * l, 2 * l + 2)],
      [Math.floor(24 / (1.5 * 2 ** l)) - SIDE / 2, Math.floor(24 / (1.5 * 2 ** l)) - SIDE / 2],
    )
  const blocks = fake.writes.filter((w) => w.buffer === clip.block)
  assert.equal(blocks.length, 1)
  assert.deepEqual(
    [...new Int32Array(blocks[0].data.buffer as ArrayBuffer, 0, 4 * LEVELS)].filter(
      (_, k) => k % 4 < 2,
    ),
    [...clip.origins],
  )
})

test('a step of the eye sends the texels it brings in alone, toric, each once; a jump sends the levels whole', () => {
  const { clip, texels, data, take } = clipmapAt()
  for (const [x, z] of [
    [27.5, 20],
    [26.1, 31.7],
    [-40, 95],
    [-38, 96.5],
  ]) {
    const before = clip.origins.slice()
    assert.equal(followEye(clip, x, z), true)
    const { written, count } = take(clip)
    const want = entered(before, clip.origins)
    assert.equal(count, want.size, `${x}, ${z}: no texel sent twice`)
    assert.deepEqual(written, want, `${x}, ${z}`)
    assertWindows(clip, texels, data)
  }
  // Past every level's window: every level whole, at once.
  followEye(clip, 20000, -9000)
  const jump = take(clip)
  assert.equal(jump.count, LEVELS * SIDE * SIDE)
  assertWindows(clip, texels, data)
})

test('a still eye and an unwritten terrain send nothing', () => {
  const { clip, take, fake } = clipmapAt(31, 17)
  const bufferWrites = fake.writes.length
  assert.equal(followEye(clip, 31.2, 17.3), false)
  assert.equal(followWrites(clip), false)
  assert.equal(take(clip).count, 0)
  assert.equal(fake.writes.length, bufferWrites)
})

test('a write of the terrain sends again the texels it changed, about its components alone', () => {
  // Six components a side: the middle ones' texels lie far from the terrain's edge.
  const { clip, texels, data, take } = clipmapAt(72, 72, hillsTerrain(1.5, 6))
  const state = terrainState(data, {} as Object3D, {} as Material, () => undefined)
  const writes: [string, () => void][] = [
    [
      'weights',
      () => writeWeights(state, LAYER, { x: 36, z: 40, width: 4, depth: 3 }, new Array(12).fill(1)),
    ],
    [
      'heights',
      () => writeHeights(state, { x: 50, z: 30, width: 3, depth: 3 }, new Array(9).fill(-7)),
    ],
    [
      'edge heights',
      () => writeHeights(state, { x: 40, z: 94, width: 3, depth: 3 }, new Array(9).fill(9)),
    ],
    ['holes', () => writeHoles(state, { x: 9, z: 9, width: 2, depth: 2 }, [1, 1, 1, 1])],
    [
      'filled',
      () => writeHoles(state, { x: 16, z: 16, width: 4, depth: 4 }, new Array(16).fill(0)),
    ],
  ]
  for (const [what, write] of writes) {
    write()
    assert.equal(followWrites(clip), true, what)
    const { count, written } = take(clip)
    // The components written and the blocks about them — to the window's edge past the terrain's,
    // whose heights repeat its edge —: never a level's whole window.
    const finest = [...written].filter((key) => key.startsWith('0,')).length
    assert.ok(finest > 0 && finest < (SIDE * SIDE) / 4, `${what}: ${finest} texels at level 0`)
    assert.ok(count < (LEVELS * SIDE * SIDE) / 4, `${what}: ${count} texels`)
    assert.ok(written.size === count, `${what}: each texel once`)
    assertWindows(clip, texels, data)
    assert.equal(followWrites(clip), false, `${what}: sent once`)
  }
})

test('two writes far apart send their own texels alone, not the ground between them', () => {
  // Components (1, 1) and (4, 4) of six a side, each written alone, then both at once.
  const near = { x: 20, z: 20, width: 2, depth: 2 },
    far = { x: 75, z: 75, width: 2, depth: 2 }
  const sent = (regions: (typeof near)[]) => {
    const { clip, texels, data, take } = clipmapAt(72, 72, hillsTerrain(1.5, 6))
    const state = terrainState(data, {} as Object3D, {} as Material, () => undefined)
    for (const region of regions) writeHeights(state, region, [-3, -3, -3, -3])
    assert.equal(followWrites(clip), true)
    const got = take(clip)
    assertWindows(clip, texels, data)
    return got
  }
  const alone = [sent([near]).written, sent([far]).written],
    both = sent([near, far])
  const union = new Set([...alone[0], ...alone[1]])
  assert.deepEqual(both.written, union, 'the two regions, nothing between them')
  assert.equal(both.count, union.size, 'a texel the two share sent once')
  // At level 0 each region is a component and the blocks about it: the ground between them, three
  // components a side, is never sent.
  const finest = [...both.written].filter((key) => key.startsWith('0,')).length
  assert.ok(finest < 2 * 32 * 32, `${finest} texels at level 0`)
})

test('a texel of any level reads one hole flag: the holes by level made once, each component written made again', () => {
  // Every quad a hole but a few, on 4 × 4 components of 64 quads: a coarse quad is a hole where all
  // under it are, read once for each texel however coarse its level.
  const grid = terrainGrid([4, 4], 64, 1.5),
    data = terrainSamples(grid, undefined, [{ name: 'rock' }, { name: 'grass' }])
  const quadsX = grid.samplesX - 1
  data.holes.fill(1)
  for (const [i, j] of [
    [3, 5],
    [40, 41],
    [130, 7],
    [255, 255],
    [200, 64],
  ])
    data.holes[j * quadsX + i] = 0
  data.holeCount = data.holes.reduce((sum, hole) => sum + hole, 0)
  let reads = 0
  const holes = new Proxy(data.holes, {
    get(target, key) {
      if (typeof key === 'string' && /^\d+$/.test(key)) reads++
      return Reflect.get(target, key)
    },
  })
  const counted = Object.assign(data, { holes }) as TerrainSamples
  const { clip, texels, device, take } = clipmapAt(190, 190, counted)
  assertWindows(clip, texels, data)
  // The levels sent again (another layer, then back): the level-0 texels on the terrain alone read
  // a hole, where every level-0 quad under each texel was read before (about 5 · 65536 here).
  const gpu = {}
  for (const layer of [0, LAYER]) {
    const again = ensureGroundClipmap(device, counted, layer, gpu)
    reads = 0
    followEye(again, 190, 190)
    assert.ok(reads <= SIDE * SIDE, `${reads} hole reads for every level`)
  }
  take(clip)
  // A hole filled: its component made again, a level-0 quad read once at most, and its texels.
  const state = terrainState(counted, {} as Object3D, {} as Material, () => undefined)
  writeHoles(state, { x: 64, z: 64, width: 16, depth: 16 }, new Array(256).fill(0))
  reads = 0
  assert.equal(followWrites(clip), true)
  const { written } = take(clip)
  const finest = [...written].filter((key) => key.startsWith('0,')).length
  assert.ok(reads <= 64 * 64 + finest, `${reads} hole reads`)
  assertWindows(clip, texels, data)
})

test('an absent component grows no blade: its quads holes, sent again as it goes and comes back', () => {
  // Six components a side: the middle ones' texels lie far from the terrain's edge.
  const { clip, texels, data, take } = clipmapAt(72, 72, hillsTerrain(1.5, 6))
  const state = terrainState(data, {} as Object3D, {} as Material, () => undefined)
  const quad = data.grid.quad
  // Points of component (2, 3) — its edge with (1, 3) among them — and of its neighbours.
  const inside: [number, number][] = [
    [32.5 * quad, 51.25 * quad],
    [40.4 * quad, 63.6 * quad],
    [47.9 * quad, 48.1 * quad],
    [32 * quad, 56.5 * quad],
  ]
  const outside: [number, number][] = [
    [31.5 * quad, 51.25 * quad],
    [40.4 * quad, 64.4 * quad],
    [48.1 * quad, 50 * quad],
  ]
  const ground = (x: number, z: number) => groundAt(texels, clip.origins, data.grid, x, z)
  for (const [present, what] of [
    [false, 'gone'],
    [true, 'back'],
  ] as const) {
    setComponent(state, 2, 3, present)
    assert.equal(followWrites(clip), true, `${what}: sent again`)
    const { count } = take(clip)
    assert.ok(count > 0 && count < (LEVELS * SIDE * SIDE) / 4, `${what}: ${count} texels`)
    assertWindows(clip, texels, data)
    for (const [x, z] of inside) assert.equal(ground(x, z).hole, !present, `${what}: ${x}, ${z}`)
    for (const [x, z] of outside) assert.equal(ground(x, z).hole, false, `${what}: ${x}, ${z}`)
    assert.equal(followWrites(clip), false, `${what}: sent once`)
  }
  // Present again while present: nothing changed, nothing sent.
  setComponent(state, 2, 3, true)
  assert.equal(followWrites(clip), false)
})

test("the weight is 0 off the terrain, the block maxima bound it, a hole is the mesh's", () => {
  const { clip, texels, data } = clipmapAt()
  const quad = data.grid.quad,
    extent = 32 * quad
  for (const [x, z] of [
    [-0.3, 10],
    [extent + 0.2, 5],
    [12, -4],
    [-30, -30],
    [extent + 60, extent + 2],
  ])
    assert.equal(groundAt(texels, clip.origins, data.grid, x, z).weight, 0, `${x}, ${z}`)
  // Quad (5, 7) is a hole at level 0, its neighbours are not; the 4 × 4 holes from (16, 16) make a
  // hole of level 1 and 2, not of level 3, where solid quads lie under it.
  const at = (i: number, j: number) =>
    groundAt(texels, clip.origins, data.grid, (i + 0.4) * quad, (j + 0.6) * quad)
  assert.equal(at(5, 7).hole, true)
  assert.equal(at(4, 7).hole, false)
  assert.equal(at(5, 8).hole, false)
  assert.equal(at(17, 18).hole, true)
  const coarse = (l: number) => {
    const t = expectedTexel(data, l, 16 / 2 ** l, 16 / 2 ** l)
    return t[2] === 255
  }
  assert.deepEqual([1, 2, 3].map(coarse), [true, true, false])
  // Every point's weight under its block's most, at every level.
  for (let k = 0; k < 4000; k++) {
    const x = (halton(k + 1, 2) * 1.4 - 0.2) * extent,
      z = (halton(k + 1, 3) * 1.4 - 0.2) * extent,
      ground = groundAt(texels, clip.origins, data.grid, x, z)
    assert.ok(
      ground.weight <= groundBlockMax(texels, clip.origins, quad, x, z, ground.level) + 1e-12,
    )
  }
})

const variety = (overrides: Partial<CheckedVariety> = {}): CheckedVariety => ({
  ...{ model: undefined as never, density: 400, useGrid: true, placementJitter: 0 },
  ...{ startCullDistance: 100, endCullDistance: 100, allowedDensityRange: [0, 1] },
  ...{ scaling: 'uniform', scaleX: [1, 1], scaleY: [1, 1], scaleZ: [1, 1] },
  ...{ randomRotation: false, alignToSurface: true, castShadow: true, rank: 0 },
  ...overrides,
})

/** The copies a piece grows, run to its end. */
function grown(data: TerrainSamples, piece: GrassPiece, v: CheckedVariety) {
  const steps = growPiece(data, LAYER, piece, v)
  for (;;) {
    const step = steps.next()
    if (step.done) return step.value
  }
}

/** The places `growPiece` keeps if the terrain reads as `ground` does at each, its draws replayed:
 *  two for each cell's point on the grid, then the one `keeps` draws for a weight within the range,
 *  with no scale and no turn drawn. */
function keptBy(
  points: [number, number][],
  ground: (x: number, z: number) => GroundSample,
  seed: number,
  grid: boolean,
) {
  const next = lcgFractions(seed),
    kept: [number, number, GroundSample][] = []
  for (const [x, z] of points) {
    if (grid) {
      next()
      next()
    }
    const g = ground(x, z)
    if (g.weight > 0 && g.weight <= 1 && g.weight >= next() && !g.hole) kept.push([x, z, g])
  }
  return kept
}

test("the ground read at a point is the CPU grass's: its height, normal, weight and holes, diagonals and component edges among them", () => {
  const { clip, texels, data } = clipmapAt()
  const quad = data.grid.quad,
    extent = 32 * quad
  const ground = (x: number, z: number) => groundAt(texels, clip.origins, data.grid, x, z)
  // On the grid, half a quad apart: every quad's two points on its diagonal, its two off it, the
  // points either side of the components' edge (16 quads).
  const cells = 64,
    onGrid: [number, number][] = []
  for (let i = 0; i < cells; i++)
    for (let j = 0; j < cells; j++)
      onGrid.push([((i + 0.5) * extent) / cells, ((j + 0.5) * extent) / cells])
  const scattered: [number, number][] = []
  const piece = { x: 0, z: 0, extent, cells: 48, seed: 11, halton: 3 }
  for (let k = 0; k < 48 * 48; k++)
    scattered.push([
      piece.x + halton(k + piece.halton, 2) * extent,
      piece.z + halton(k + piece.halton, 3) * extent,
    ])
  for (const [grid, points, p] of [
    [true, onGrid, { ...piece, cells, seed: 5 }],
    [false, scattered, piece],
  ] as const) {
    const copies = grown(data, p, variety({ useGrid: grid })),
      kept = keptBy(points as [number, number][], ground, p.seed, grid)
    assert.ok(kept.length > 500, `${kept.length} copies`)
    assert.equal(copies.length / 16, kept.length, grid ? 'grid' : 'halton')
    kept.forEach(([x, z, g], k) => {
      const o = 16 * k
      assert.equal(copies[o + 12], Math.fround(x))
      assert.equal(copies[o + 14], Math.fround(z))
      assert.ok(Math.abs(copies[o + 13] - g.height) < 1e-5, `height at ${x}, ${z}`)
      for (let c = 0; c < 3; c++)
        assert.ok(Math.abs(copies[o + 4 + c] - g.normal[c]) < 1e-5, `normal at ${x}, ${z}`)
    })
  }
  // On a component's edge and on a sample, the height of the samples and the line between them.
  const h = (i: number, j: number) => data.heights[j * data.grid.samplesX + i]
  assert.equal(ground(16 * quad, 16 * quad).height, h(16, 16))
  assert.ok(
    Math.abs(ground(16 * quad, 9.25 * quad).height - (h(16, 9) * 0.75 + h(16, 10) * 0.25)) < 1e-6,
  )
})

test('the WGSL reads the ground as its twin does', () => {
  const { clip, texels, data } = clipmapAt(-12, 40)
  const quad = data.grid.quad
  const origin = Array.from({ length: LEVELS }, (_, l) => [
    clip.origins[2 * l],
    clip.origins[2 * l + 1],
    0,
    0,
  ])
  const load = (texture: string, c: number[], layer: number) => {
    if (texture === 'ranges') {
      const r = groundBlockRange(texels, c[0], c[1], layer)
      return [r[0], r[1], 0, 1]
    }
    const at = (layer * SIDE + c[1]) * SIDE + c[0]
    return texture === 'heights'
      ? [texels.heights[at], 0, 0, 1]
      : [...texels.words.subarray(4 * at, 4 * at + 4)].map((b) => b / 255)
  }
  const run = shaderRun<{
    groundAt(p: number[]): {
      height: number
      normal: number[]
      weight: number
      heightWeight: number
      hole: boolean
      level: number
    }
    groundBlockMax(p: number[], level: number): number
    groundBlockRange(b: number[], level: number): number[]
    groundPlaceAt(p: number[]): { cell: number[]; fraction: number[]; size: number; level: number }
    groundBlockMaxAt(place: object): number
  }>(
    wgslModule(
      groundClipmapBindings(0, 0),
      groundRangesBinding(0, 3),
      groundAtWgsl,
      groundBlockMaxWgsl,
      groundPlaceAtWgsl,
      groundBlockMaxAtWgsl,
      groundBlockRangeWgsl,
    ),
    ['groundAt', 'groundBlockMax', 'groundPlaceAt', 'groundBlockMaxAt', 'groundBlockRange'],
    {
      groundBlock: { origin, quad: [quad, 32 * quad, 32 * quad, 0] },
      groundHeights: 'heights',
      groundWords: 'words',
      groundRanges: 'ranges',
      textureLoad: load,
    },
  )
  for (let k = 0; k < 3000; k++) {
    const x = (halton(k + 7, 2) - 0.5) * 3000,
      z = (halton(k + 7, 3) - 0.5) * 3000
    const twin = groundAt(texels, clip.origins, data.grid, x, z),
      wgsl = run.groundAt([x, z])
    assert.equal(wgsl.level, twin.level, `level at ${x}, ${z}`)
    assert.equal(wgsl.hole, twin.hole)
    assert.ok(Math.abs(wgsl.height - twin.height) < 1e-6)
    assert.ok(Math.abs(wgsl.weight - twin.weight) < 1e-6)
    assert.ok(Math.abs(wgsl.heightWeight - twin.heightWeight) < 1e-6)
    for (let c = 0; c < 3; c++) assert.ok(Math.abs(wgsl.normal[c] - twin.normal[c]) < 1e-6)
    // The place read once, then the block's most at it: as the twin, and as at its level.
    const place = run.groundPlaceAt([x, z]),
      twinPlace = groundPlaceAt(clip.origins, quad, x, z)
    assert.equal(place.level, twinPlace.level)
    if (twinPlace.level >= 0) {
      assert.deepEqual(place.cell, [twinPlace.u, twinPlace.v])
      assert.ok(Math.abs(place.fraction[0] - twinPlace.fx) < 1e-6)
      assert.ok(Math.abs(place.fraction[1] - twinPlace.fz) < 1e-6)
    }
    assert.equal(run.groundBlockMaxAt(place), groundBlockMaxAt(texels, twinPlace))
    if (twin.level >= 0) {
      // The block's range, any index modulo its side: as the twin's, about the height read there.
      const b = [Math.floor(twinPlace.u / 4), Math.floor(twinPlace.v / 4)]
      const range = groundBlockRange(texels, b[0], b[1], twin.level)
      assert.deepEqual(run.groundBlockRange(b, twin.level), [...range])
      assert.ok(range[0] <= twin.height + 1e-4 && twin.height <= range[1] + 1e-4)
      assert.equal(
        run.groundBlockMax([x, z], twin.level),
        groundBlockMax(texels, clip.origins, quad, x, z, twin.level),
      )
      assert.equal(
        groundBlockMaxAt(texels, twinPlace),
        groundBlockMax(texels, clip.origins, quad, x, z, twin.level),
      )
    }
  }
})

test("a clipmap is the view's and the terrain's: found again, sent anew for another layer, let go with the view", () => {
  const { clip, device, data, gpu, take, fake } = clipmapAt()
  assert.equal(ensureGroundClipmap(device, data, LAYER, gpu), clip)
  assert.equal(groundClipmapBytes(gpu), 5 * (SIDE * SIDE * 8 + 65 * 65 * 8) + 96)
  ensureGroundClipmap(device, data, 0, gpu)
  followEye(clip, 24, 24)
  assert.equal(take(clip).count, LEVELS * SIDE * SIDE, 'another layer: every level anew')
  const other = ensureGroundClipmap(device, hillsTerrain(), LAYER, gpu)
  assert.notEqual(other, clip)
  assert.equal(releaseGroundClipmap(data, gpu), true)
  assert.equal(releaseGroundClipmap(data, gpu), false)
  assert.equal(releaseGroundClipmapView(gpu), true)
  assert.equal(groundClipmapBytes(gpu), 0)
  assert.ok(fake.textures.every((t) => t.label?.startsWith('Trillion3D grass ground')))
})

test('a clipmap made on a replaced device is destroyed at once, the old device running nothing more', () => {
  const { clip, data, gpu, fake } = clipmapAt()
  const next = clipmapDevice()
  const made = ensureGroundClipmap(next.device, data, LAYER, gpu)
  assert.notEqual(made, clip)
  assert.equal(made.device, next.device)
  // The old textures and block destroyed now, not left on a retire list no submit will walk.
  for (const resource of [clip.heights, clip.words, clip.ranges, clip.block])
    assert.ok(fake.destroyed.includes(resource as never), resource.label)
  assert.equal(groundClipmapBytes(gpu), 5 * (SIDE * SIDE * 8 + 65 * 65 * 8) + 96, 'one held')
})

test("the height layer's weight is the fourth channel, a clipmap a height layer, one asked for none shared", () => {
  const data = hillsTerrain()
  const kit = clipmapDevice(),
    gpu = {}
  const plain = ensureGroundClipmap(kit.device, data, LAYER, gpu)
  followEye(plain, 24, 24)
  kit.take(plain)
  assertWindows(plain, kit.texels, data)
  // A clipmap asked for none holds 1 there, every texel.
  assert.equal(groundAt(kit.texels, plain.origins, data.grid, 3.3, 7.9).heightWeight, 1)
  // Another variety of the layer, mown by layer 0: its own clipmap, the rock's weight in it.
  const mown = ensureGroundClipmap(kit.device, data, LAYER, gpu, 0)
  assert.notEqual(mown, plain)
  assert.equal(ensureGroundClipmap(kit.device, data, LAYER, gpu, 0), mown, 'found again')
  assert.equal(ensureGroundClipmap(kit.device, data, LAYER, gpu), plain, 'none: the first')
  assert.equal(groundClipmapBytes(gpu), 2 * (5 * (SIDE * SIDE * 8 + 65 * 65 * 8) + 96))
  followEye(mown, 24, 24)
  kit.take(mown)
  assertWindows(mown, kit.texels, data)
  // Read as the layer's weight is, blended between the four texels about the point.
  const { samplesX } = data.grid,
    quad = data.grid.quad
  const rock = (i: number, j: number) => data.weights[2 * (j * samplesX + i)] / 255
  for (const [x, z] of [
    [3.3, 7.9],
    [20.05, 11.5],
    [40.2, 2.25],
  ]) {
    const g = groundAt(kit.texels, mown.origins, data.grid, x, z)
    assert.equal(g.level, 0)
    const i = Math.floor(x / quad),
      j = Math.floor(z / quad),
      fx = x / quad - i,
      fz = z / quad - j
    const low = rock(i, j) + (rock(i + 1, j) - rock(i, j)) * fx,
      high = rock(i, j + 1) + (rock(i + 1, j + 1) - rock(i, j + 1)) * fx
    assert.ok(Math.abs(g.heightWeight - (low + (high - low) * fz)) < 1e-9, `${x}, ${z}`)
  }
  // Only a clipmap asked for a height layer makes none share it: one asked for none is the first.
  const alone = {}
  const first = ensureGroundClipmap(kit.device, data, LAYER, alone, 0)
  assert.equal(ensureGroundClipmap(kit.device, data, LAYER, alone), first)
  assert.equal(releaseGroundClipmap(data, gpu), true)
  assert.equal(groundClipmapBytes(gpu), 0)
})

test('a component held but not drawn grows no blade: its quads holes at every level, sent again as it is drawn and left', () => {
  const { clip, texels, data, device, gpu, take } = clipmapAt(72, 72, hillsTerrain(1.5, 6))
  const { componentsX } = data.grid
  const held: ({ level: number } | undefined)[] = Array.from(
    { length: data.revisions.length },
    () => ({
      level: 0,
    }),
  )
  assert.equal(ensureGroundClipmap(device, data, LAYER, gpu, null, held), clip)
  assert.equal(followWrites(clip), false, 'every one drawn: nothing to send')
  const rank = 3 * componentsX + 2,
    quad = data.grid.quad
  const inside: [number, number][] = [
    [32.5 * quad, 51.25 * quad],
    [47.9 * quad, 48.1 * quad],
  ]
  const ground = (x: number, z: number) => groundAt(texels, clip.origins, data.grid, x, z)
  for (const [level, what] of [
    [-1, 'not drawn'],
    [1, 'drawn'],
  ] as const) {
    held[rank]!.level = level
    assert.equal(followWrites(clip), true, `${what}: sent again`)
    const { count } = take(clip)
    assert.ok(count > 0 && count < (LEVELS * SIDE * SIDE) / 4, `${what}: ${count} texels`)
    const drawn = (k: number) => held[k]!.level >= 0
    assertWindows(clip, texels, data, drawn)
    for (const [x, z] of inside) assert.equal(ground(x, z).hole, level < 0, `${what}: ${x}, ${z}`)
    assert.equal(followWrites(clip), false, `${what}: sent once`)
  }
  // A component no longer held is not drawn; one followed by none again is drawn.
  held[rank] = undefined
  assert.equal(followWrites(clip), true)
  take(clip)
  assert.equal(ground(...inside[0]).hole, true)
  ensureGroundClipmap(device, data, LAYER, gpu)
  assert.equal(followWrites(clip), true)
  take(clip)
  assert.equal(ground(...inside[0]).hole, false)
  assert.equal(followWrites(clip), false)
})
