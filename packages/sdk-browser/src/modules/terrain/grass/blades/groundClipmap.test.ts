// The ground clipmap the GPU's grass reads: each level's texels the terrain's samples one in 2^l
// — height, the layer's weight (none off the terrain), the hole as the mesh leaves it out, the
// block's most weight —, sent once as the eye brings them in (only those, toric), the texels a write
// changed sent again, nothing at a still eye.
import test from 'node:test'
import assert from 'node:assert/strict'
import { halton } from '../../../../../../math/src/sequence/halton.ts'
import type { Material } from '../../../../../../sdk-core/src/world/material/index.ts'
import type { Object3D } from '../../../../../../sdk-core/src/world/object/object3d.ts'
import { setComponent, writeHeights, writeHoles, writeWeights } from '../../edits.ts'
import { terrainState } from '../../state.ts'
import { terrainGrid } from '../../grid.ts'
import { terrainSamples, type TerrainSamples } from '../../samples.ts'
import { ensureGroundClipmap, followEye, followWrites } from './groundClipmap.ts'
import {
  GROUND_CLIPMAP_LEVELS as LEVELS,
  GROUND_CLIPMAP_SIDE as SIDE,
  groundAt,
  groundBlockMax,
} from './groundClipmapWgsl.ts'
import { hillsTerrain } from './groundClipmap.fixture.ts'
import {
  LAYER,
  expectedTexel,
  assertWindows,
  entered,
  clipmapAt,
} from './groundClipmapChecks.fixture.ts'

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
