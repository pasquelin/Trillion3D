// The blades sown with no memory (`seedWgsl.ts`, its twin `seed.ts`): a nested lattice — a blade of
// level k is one of level k − 1, at the same place —, rings of leaves as many wherever the eye
// stands, the same blades at the same places and sizes from any eye, thinned by their own hashes,
// the layer's weight a chance and its holes none, sub-pixel widening that keeps the coverage; the
// shader's text run on the processor answers as the twin.
import test from 'node:test'
import assert from 'node:assert/strict'
import { maxOf, minOf } from '../../../../../../math/src/sequence/lists.ts'
import { wgslModule } from '../../../../../../math/src/wgsl/assemble.ts'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../../../materials/texture/shaderRunMatrix.fixture.ts'
import { checkedGrass, type CheckedBlades } from '../grassOptions.ts'
import type { TerrainLayer } from '../../layers.ts'
import { ensureGroundClipmap, followEye } from './groundClipmap.ts'
import { clipmapDevice, hillsTerrain } from './groundClipmap.fixture.ts'
import {
  GROUND_CLIPMAP_LEVELS,
  GROUND_CLIPMAP_SIDE as SIDE,
  GROUND_HEIGHT_WEIGHT,
  GROUND_RANGE_SIDE,
  groundAt,
  groundBlockRange,
  groundClipmapBindings,
  groundRangesBinding,
} from './groundClipmapWgsl.ts'
import {
  BLADE_ALBEDO,
  BLADE_HEIGHT_LAYER,
  BLADE_NO_RECORD,
  BLADE_NONE,
  BLADE_PYRAMID,
  BLADE_SEED,
  BLADE_SEED_WGSL,
  BLADE_ARGS_WGSL,
  BLADE_TILE,
  bladeLeafWgsl,
  bladePlaceWgsl,
  bladeRangeWgsl,
  bladeSeedWgsl,
  bladeTileShownWgsl,
  bladeTintWgsl,
} from './seedWgsl.ts'
import { UNDERSIDE_TEXEL } from './undersideWgsl.ts'
import {
  bladeCarried,
  bladeCell,
  bladeChild,
  bladeHash,
  bladeLeaf,
  bladePlace,
  bladeRange,
  BLADE_RECORDS_MOST,
  bladeSeed,
  bladeSeedOf,
  bladeSeedValues,
  bladeTileShown,
  bladeTileThreads,
  bladeTint,
  bladeUnit,
  forEachRingCell,
  ringRadius,
  writeBladeSeed,
  type BladeSeed,
  type BladeSeedValues,
  type GroundRead,
} from './seed.ts'

const LAYERS: TerrainLayer[] = [{ name: 'rock' }, { name: 'grass' }]

/** A variety of blades checked as the page would write it, `blades` and the rest its fields. */
function variety(fields: Record<string, unknown> = {}, blades: Record<string, unknown> = {}) {
  const grass = checkedGrass(
    { layer: 'grass', varieties: [{ blades, ...fields } as never] },
    LAYERS,
  )
  return grass.blades[0] as CheckedBlades
}

/** A view from `eye` (the terrain's local metres) looking along `look`, `focal` pixels at a unit
 *  depth, 400 × 300 pixels, reverse-Z with an infinite far plane. */
function view(
  eye: [number, number, number],
  look: [number, number, number] = [1, -0.3, 0.2],
  focal = 200,
  { lift = 1.7, pyramid = false, albedo = false } = {},
) {
  const length = Math.hypot(...look)
  const f = look.map((v) => v / length) as [number, number, number]
  const r = [f[2], 0, -f[0]].map((v, _, a) => v / Math.hypot(...a)) as [number, number, number]
  const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]]
  const width = 400,
    height = 300,
    near = 0.1,
    sx = (2 * focal) / width,
    sy = (2 * focal) / height
  // Column-major: clip.x = sx·(r·p), clip.y = sy·(u·p), clip.z = near, clip.w = f·p.
  const m = new Array<number>(16).fill(0)
  for (let c = 0; c < 3; c++) {
    m[4 * c] = sx * r[c]!
    m[4 * c + 1] = sy * u[c]!
    m[4 * c + 3] = f[c]!
  }
  m[14] = near
  return { eye, lift, localToClip: m, forward: f, focal, near, width, height, pyramid, albedo }
}

/** The hills terrain's grass layer as a clipmap about `(x, z)`, read as the twin reads it, its
 *  heights times `steep` (its hills rise hundreds of metres across the terrain), the rock its
 *  height layer where `mown`. */
function groundNear(x: number, z: number, steep = 1, mown = false): GroundRead {
  const kit = clipmapDevice(),
    data = hillsTerrain(1.5, 8)
  for (let s = 0; s < data.heights.length; s++) data.heights[s] *= steep
  const clip = ensureGroundClipmap(kit.device, data, 1, {}, mown ? 0 : null)
  followEye(clip, x, z)
  kit.take(clip)
  return {
    texels: kit.texels,
    origins: clip.origins,
    grid: data.grid,
  }
}

const SEED = bladeSeedOf('meadow', 0)

/** The seeding's values for `blades` seen from `eye`. */
function valuesAt(
  blades: CheckedBlades,
  eye: [number, number, number],
  options: Parameters<typeof view>[3] = {},
  look?: [number, number, number],
  focal?: number,
) {
  return bladeSeedValues(blades, 1, SEED, view(eye, look, focal, options), [-10, 20])!
}

/** The seeding's values for `blades` seen from 1.7 m over `ground` at `(x, z)`, looking a little
 *  down, `focal` 600, the terrain's ground from the lowest of its texels to the highest. */
function valuesOver(
  ground: GroundRead,
  blades: CheckedBlades,
  x: number,
  z: number,
  options: Parameters<typeof view>[3] = {},
) {
  const under = groundAt(ground.texels, ground.origins, ground.grid, x, z).height
  const range: [number, number] = [
    ground.texels.heights.reduce((a, b) => Math.min(a, b)),
    ground.texels.heights.reduce((a, b) => Math.max(a, b)),
  ]
  return bladeSeedValues(
    blades,
    1,
    SEED,
    view([x, under + 1.7, z], [1, -0.2, 0.3], 600, options),
    range,
  )!
}

/** Every leaf of every ring, as the passes walk them. */
function leaves(uni: BladeSeedValues) {
  const all: [number, number, number][] = []
  for (let k = 0; k < uni.rings; k++) forEachRingCell(uni, k, (x, z) => all.push([x, z, k]))
  return all
}

test('a blade of level k is one of level k − 1, at the same place: the nested lattice', () => {
  const uni = valuesAt(variety(), [40, 5, 40])
  for (let n = 0; n < 4000; n++) {
    const k = 1 + (n % 6),
      x = ((n * 7919) % 2001) - 1000,
      z = ((n * 104729) % 1999) - 999
    const [cx, cz] = bladeChild(uni, x, z, k)
    const child: [number, number] = [2 * x + cx, 2 * z + cz]
    assert.deepEqual(bladeCell(uni, x, z, k), bladeCell(uni, ...child, k - 1))
    assert.ok(bladeCarried(uni, ...child, k - 1), 'the chosen child knows its parent carries it')
    for (let other = 0; other < 4; other++) {
      const o: [number, number] = [2 * x + (other & 1), 2 * z + (other >> 1)]
      if (o[0] !== child[0] || o[1] !== child[1]) assert.ok(!bladeCarried(uni, ...o, k - 1))
    }
  }
})

test('the rings are a partition: each blade is found in one leaf at most, every leaf within the tiles the first pass walks', () => {
  const uni = valuesAt(variety({ endCullDistance: 100 }), [40, 5, 40])
  assert.ok(uni.rings >= 3, `${uni.rings} rings`)
  const seen = new Set<string>()
  for (const [x, z, k] of leaves(uni)) {
    const id = bladeCell(uni, x, z, k).join(',')
    assert.ok(!seen.has(id), `blade ${id} twice`)
    seen.add(id)
  }
  // A brute-force walk of each level over a square well past the tiles finds no leaf outside them.
  for (let k = 0; k < uni.rings; k++) {
    const [ox, oz] = uni.ringOrigin[k]!,
      side = uni.tileSide * BLADE_TILE,
      pad = 24
    for (let z = oz - pad; z < oz + side + pad; z++)
      for (let x = ox - pad; x < ox + side + pad; x++) {
        const inside = x >= ox && z >= oz && x < ox + side && z < oz + side
        if (!inside) assert.ok(!bladeLeaf(uni, x, z, k), `leaf ${x}, ${z} of level ${k} outside`)
      }
  }
})

test('the cells evaluated are as many wherever the eye stands and however fast it goes', () => {
  const blades = variety({ endCullDistance: 100 })
  const counts: number[] = [],
    threads = new Set<number>()
  for (const eye of [
    [40, 1.7, 40],
    [40.37, 1.7, 39.11],
    [-913.2, 1.7, 2711.9],
    [12345.6, 1.7, -777.7],
    [3.3, 1.7, 3.3],
  ] as [number, number, number][]) {
    const uni = valuesAt(blades, eye)
    threads.add(bladeTileThreads(uni))
    counts.push(leaves(uni).length)
    // No memory: the same eye after any other gives the same values.
    assert.deepEqual(valuesAt(blades, eye), uni)
  }
  assert.equal(threads.size, 1, 'the first pass runs as many threads from any eye')
  const least = minOf(counts),
    most = maxOf(counts)
  assert.ok(most / least < 1.02, `leaves ${counts.join(', ')}`)
})

/** Every kept blade of the rings from `uni`, by its level-0 cell. */
function keptBlades(uni: BladeSeedValues, ground: GroundRead, within?: (s: BladeSeed) => boolean) {
  const kept = new Map<string, BladeSeed>()
  for (const [x, z, k] of leaves(uni)) {
    const s = bladeSeed(uni, ground, x, z, k)
    if (s.kept && (!within || within(s))) kept.set(bladeCell(uni, x, z, k).join(','), s)
  }
  return kept
}

test('an eye crossing a ring keeps every blade at its place and size, the same ones thinned first', () => {
  // Dense enough for blades to thin within the terrain (cell 0.2 m, first ring 16 m).
  const blades = variety({ endCullDistance: 60, startCullDistance: 40 })
  const ground = groundNear(96, 96)
  const steps: Map<string, BladeSeed>[] = []
  const uni0 = valuesAt(blades, [60, 3, 96])
  const boundary = ringRadius(uni0, 0)
  // The eye walks 4 m in 0.25 m steps, the blades on a strip across ring 0's edge watched.
  const strip = (s: BladeSeed) =>
    Math.abs(s.root[2] - 96) < 3 && s.root[0] > 60 + boundary - 6 && s.root[0] < 60 + boundary + 6
  for (let step = 0; step <= 16; step++) {
    const uni = valuesAt(blades, [60 - 0.25 * step, 3, 96])
    steps.push(keptBlades(uni, ground, strip))
  }
  const all = new Map<string, BladeSeed>()
  let back = 0,
    kept = 0
  for (const [id] of steps[0]!) {
    let gone = false
    for (const step of steps) {
      const s = step.get(id)
      if (!s) {
        gone = true
        continue
      }
      if (gone) back++
    }
  }
  for (const step of steps)
    for (const [id, s] of step) {
      kept++
      const first = all.get(id)
      if (!first) all.set(id, s)
      else {
        assert.deepEqual(s.root, first.root, `blade ${id} moved`)
        assert.equal(s.height, first.height, `blade ${id} grew`)
        assert.equal(s.width, first.width)
        assert.equal(s.packed, first.packed)
      }
    }
  assert.ok(all.size > 200, `${all.size} blades watched`)
  // Moving away, a blade let go never comes back but at a cell's width of a ring's edge.
  assert.ok(back <= 0.01 * all.size, `${back} of ${all.size} came back (${kept} kept in all)`)
})

test("a blade's height and width never move with the distance: only how many are kept does", () => {
  const blades = variety({ endCullDistance: 200, startCullDistance: 150 })
  const ground = groundNear(96, 96)
  const near = keptBlades(valuesAt(blades, [90, 3, 96]), ground)
  const far = keptBlades(valuesAt(blades, [30, 3, 96]), ground)
  let both = 0
  for (const [id, s] of far) {
    const t = near.get(id)
    if (!t) continue
    both++
    assert.equal(s.height, t.height)
    assert.equal(s.width, t.width)
    assert.equal(s.packed, t.packed)
  }
  assert.ok(both > 1000, `${both} blades seen from both`)
})

test('the layer weighs as a chance: none in a hole, none outside the allowed weights, kept as the weight says', () => {
  const blades = variety({ endCullDistance: 200, startCullDistance: 200 }, { clumping: 0 })
  const ground = groundNear(96, 96)
  // Within half the first ring no blade thins: the weight alone takes them.
  const uni = { ...valuesAt(blades, [96, 3, 96], {}, undefined, 600), densityScale: 0.8 }
  const bins = Array.from({ length: 5 }, () => ({ cells: 0, kept: 0, weight: 0 }))
  for (const [x, z, k] of leaves(uni)) {
    const s = bladeSeed(uni, ground, x, z, k)
    const [bx, bz] = bladeCell(uni, x, z, k)
    const a = bladeHash(uni, bx, bz, -1)
    const px = (bx + bladeUnit(a[0]!)) * uni.cell,
      pz = (bz + bladeUnit(a[1]!)) * uni.cell
    const g = groundAt(ground.texels, ground.origins, ground.grid, px, pz)
    if (s.kept) {
      assert.ok(!g.hole, 'no blade in a hole')
      assert.ok(g.weight > 0)
    }
    if (s.distance > ringRadius(uni, 0) / 2 || g.hole || g.level < 0) continue
    const bin = bins[Math.min(4, Math.floor(g.weight * 5))]!
    bin.cells++
    bin.weight += g.weight
    if (s.kept) bin.kept++
  }
  for (const { cells, kept, weight } of bins) {
    assert.ok(cells > 1500, `${cells} cells`)
    const expected = (0.8 * weight) / cells
    assert.ok(Math.abs(kept / cells - expected) < 0.035, `kept ${kept / cells} for ${expected}`)
  }
  const ranged = variety(
    { endCullDistance: 200, startCullDistance: 200, allowedDensityRange: [0.4, 0.6] },
    { clumping: 0 },
  )
  const narrow = valuesAt(ranged, [96, 3, 96])
  for (const s of keptBlades(narrow, ground).values()) {
    const g = groundAt(ground.texels, ground.origins, ground.grid, s.root[0], s.root[2])
    assert.ok(g.weight > 0.4 && g.weight <= 0.6, `weight ${g.weight}`)
  }
})

test("a height layer's weight lowers the blades, none where it weighs nothing", () => {
  const blades = variety({ endCullDistance: 30, startCullDistance: 30 }, { heightLayer: 'rock' })
  // The rock's weight as the clipmap asked for it holds it, blended at each root.
  const ground = groundNear(96, 96, 1, true)
  const uni = valuesAt(blades, [96, 3, 96])
  assert.ok(uni.flags & BLADE_HEIGHT_LAYER)
  const plain = { ...uni, flags: uni.flags & ~BLADE_HEIGHT_LAYER }
  let lower = 0
  for (const [x, z, k] of leaves(uni).slice(0, 40000)) {
    const s = bladeSeed(uni, ground, x, z, k),
      t = bladeSeed(plain, ground, x, z, k)
    if (!t.kept) continue
    const w = groundAt(ground.texels, ground.origins, ground.grid, t.root[0], t.root[2])
    if (!s.kept) {
      assert.ok(w.heightWeight * t.height < 1.5 / 255, `${w.heightWeight}`)
      continue
    }
    assert.ok(Math.abs(s.height - t.height * w.heightWeight) <= 1 / 255 + 1e-9)
    if (w.heightWeight < 0.5) lower++
  }
  assert.ok(lower > 100, `${lower} lower`)
})

test('a blade thinner than a pixel is widened to one and kept with the chance of its width: the coverage stays', () => {
  const uni = valuesAt(variety(), [0, 1.7, 0], {}, [1, 0, 0], 200)
  for (const wide of [0.05, 0.3, 0.7]) {
    // Blades 10 m ahead whose width spans `wide` pixels.
    let covered = 0
    const count = 20000
    for (let i = 0; i < count; i++) {
      const s: BladeSeed = {
        kept: true,
        root: [10, 0, ((i % 200) - 100) * 0.05],
        height: 0.4,
        width: (wide * 10) / 200,
        distance: 10,
        widen: bladeUnit(bladeHash(uni, i, 7, -9)[0]!),
        packed: 0,
      }
      if (bladeRange(uni, s, () => false) !== BLADE_NONE) covered += 1
    }
    assert.ok(Math.abs(covered / count - wide) < 0.015, `${covered / count} for ${wide}`)
  }
  // A blade a pixel wide or more is always kept.
  const s: BladeSeed = {
    kept: true,
    root: [10, 0, 0],
    height: 0.4,
    width: 0.06,
    distance: 10,
    widen: 0.99,
    packed: 0,
  }
  assert.equal(
    bladeRange(uni, s, () => false),
    2,
  )
})

test('the uniform is laid as its structure: each member at its word', () => {
  const uni = valuesAt(variety(), [3, 2, 1])
  const words = new ArrayBuffer(4 * BLADE_SEED.words)
  writeBladeSeed(words, uni)
  const f = new Float32Array(words),
    i = new Int32Array(words),
    u = new Uint32Array(words)
  assert.deepEqual([...f.subarray(BLADE_SEED.at.eye, BLADE_SEED.at.eye + 3)], [3, 2, 1])
  assert.equal(i[BLADE_SEED.at.seed], SEED)
  assert.equal(u[BLADE_SEED.at.rings], uni.rings)
  assert.equal(f[BLADE_SEED.at.cell], Math.fround(uni.cell))
  assert.deepEqual(
    [...i.subarray(BLADE_SEED.at.ringOrigin + 4, BLADE_SEED.at.ringOrigin + 6)],
    uni.ringOrigin[1]!.slice(0, 2),
  )
  assert.deepEqual([...u.subarray(BLADE_SEED.at.ranges, BLADE_SEED.at.ranges + 4)], uni.ranges)
})

/** The shader's functions run on `uni` and `ground`'s texels, the pyramid answering by `hides`,
 *  the drawn surfaces by `depth` and `albedo`. */
function runner(
  uni: BladeSeedValues,
  ground: GroundRead,
  hides: (rect: number[], nearest: number) => boolean = () => false,
  depth = (_x: number, _y: number) => 0,
  albedo = (_x: number, _y: number) => [0, 0, 0],
) {
  const load = (texture: string, c: number[], layer: number) => {
    if (texture === 'albedo') return [...albedo(c[0]!, c[1]!), 1]
    if (texture === 'ranges') return [...groundBlockRange(ground.texels, c[0]!, c[1]!, layer), 0, 1]
    const at = (layer * SIDE + c[1]!) * SIDE + c[0]!
    return texture === 'heights'
      ? [ground.texels.heights[at], 0, 0, 1]
      : [...ground.texels.words.subarray(4 * at, 4 * at + 4)].map((b) => b / 255)
  }
  const origin = Array.from({ length: 5 }, (_, l) => [
    ground.origins[2 * l],
    ground.origins[2 * l + 1],
    0,
    0,
  ])
  const { quad, samplesX, samplesZ } = ground.grid
  return shaderRun<{
    bladeLeaf(c: number[], k: number): boolean
    bladeSeed(c: number[], k: number): BladeSeed
    bladeTileShown(k: number, first: number[]): boolean
    bladeRange(s: BladeSeed): number
    bladeTint(s: BladeSeed): number
  }>(
    wgslModule(
      groundClipmapBindings(0, 1),
      groundRangesBinding(0, 4),
      bladeLeafWgsl,
      bladeSeedWgsl,
      bladeTileShownWgsl,
      bladeRangeWgsl,
      bladeTintWgsl,
    ),
    ['bladeLeaf', 'bladeSeed', 'bladeTileShown', 'bladeRange', 'bladeTint'],
    {
      uni: { ...uni, localToClip: new Mat(uni.localToClip) },
      groundBlock: { origin, quad: [quad, (samplesX - 1) * quad, (samplesZ - 1) * quad, 0] },
      groundHeights: 'heights',
      groundWords: 'words',
      groundRanges: 'ranges',
      groundAlbedo: 'albedo',
      // The map of nothing's block: its rise 1, read by the first pass's boxes.
      undersideBlock: { origin: [], texel: [UNDERSIDE_TEXEL, 1, 0, 0] },
      textureLoad: load,
      hiddenByPyramid: hides,
      hizOpaqueDepth: (p: number[]) => depth(p[0]!, p[1]!),
    },
  )
}

test('the shader answers as its twin: leaves, blades, tiles, ranges and tints', () => {
  const blades = variety(
    { endCullDistance: 60, startCullDistance: 30 },
    { heightLayer: 'rock', width: [0.02, 0.05] },
  )
  const ground = groundNear(96, 96, 0.02)
  for (let t = 0; t < ground.texels.words.length / 4; t++)
    ground.texels.words[4 * t + GROUND_HEIGHT_WEIGHT] = (t * 37) & 255
  const uni = valuesOver(ground, blades, 80, 90, { pyramid: true, albedo: true })
  // A pyramid hiding a box by a hash of its rectangle; the drawn depth the root's on even columns.
  const hides = (rect: number[], nearest: number) =>
    ((rect[0]! * 31 + rect[3]!) & 3) === 0 && nearest > 0
  const depth = (x: number, y: number) => ((x & 1) === 0 ? 0.01 : 0.9) + 0 * y
  const albedo = (x: number, y: number) => [(x % 7) / 7, (y % 5) / 5, 0.25]
  const run = runner(uni, ground, hides, depth, albedo)
  const drawn = { depth, albedo }
  let kept = 0,
    ranged = 0
  const all = leaves(uni)
  for (let n = 0; n < all.length; n += 13) {
    const [x, z, k] = all[n]!
    assert.equal(run.bladeLeaf([x, z], k), true)
    assert.equal(run.bladeLeaf([x + 1, z], k), bladeLeaf(uni, x + 1, z, k))
    const s = bladeSeed(uni, ground, x, z, k),
      w = run.bladeSeed([x, z], k)
    assert.equal(w.kept, s.kept, `cell ${x}, ${z} of level ${k}`)
    assert.equal(w.distance, s.distance)
    if (!s.kept) continue
    kept++
    assert.deepEqual(
      [w.root, w.height, w.width, w.widen, w.packed],
      [s.root, s.height, s.width, s.widen, s.packed],
    )
    const range = bladeRange(uni, s, hides)
    assert.equal(run.bladeRange(w), range)
    if (range === BLADE_NONE) continue
    ranged++
    assert.equal(run.bladeTint(w), bladeTint(uni, s, drawn))
  }
  assert.ok(kept > 300 && ranged > 50, `${kept} kept, ${ranged} drawn`)
  for (let k = 0; k < uni.rings; k++)
    for (let j = 0; j < uni.tileSide ** 2; j += 3) {
      const [ox, oz] = uni.ringOrigin[k]!
      const first = [
        ox + (j % uni.tileSide) * BLADE_TILE,
        oz + Math.floor(j / uni.tileSide) * BLADE_TILE,
      ]
      assert.equal(
        run.bladeTileShown(k, first),
        bladeTileShown(uni, ground, k, first[0]!, first[1]!, hides),
        `tile ${j} of ring ${k}`,
      )
    }
  assert.ok(uni.flags & BLADE_PYRAMID && uni.flags & BLADE_ALBEDO)
})

test('a tile the first pass drops holds no drawn blade', () => {
  const blades = variety({ endCullDistance: 60, startCullDistance: 30 })
  const ground = groundNear(96, 96, 0.02)
  const uni = valuesOver(ground, blades, 80, 90)
  for (let k = 0; k < uni.rings; k++) {
    const [ox, oz] = uni.ringOrigin[k]!
    for (let j = 0; j < uni.tileSide ** 2; j++) {
      const fx = ox + (j % uni.tileSide) * BLADE_TILE,
        fz = oz + Math.floor(j / uni.tileSide) * BLADE_TILE
      if (bladeTileShown(uni, ground, k, fx, fz, () => false)) continue
      for (let c = 0; c < BLADE_TILE * BLADE_TILE; c++) {
        const x = fx + (c % BLADE_TILE),
          z = fz + Math.floor(c / BLADE_TILE)
        if (!bladeLeaf(uni, x, z, k)) continue
        const s = bladeSeed(uni, ground, x, z, k)
        if (s.kept)
          assert.equal(
            bladeRange(uni, s, () => false),
            BLADE_NONE,
            `tile ${j} of ring ${k}`,
          )
      }
    }
  }
})

test("the first pass boxes a tile on its own ground, not the terrain's: fewer tiles, none dropped that draws a blade", () => {
  // Steep hills under a low eye looking along them: the terrain's ground spans far more than a
  // tile's, so the box over it reaches into view where the tile's own lies outside or under.
  const blades = variety({ endCullDistance: 60, startCullDistance: 30 })
  const ground = groundNear(96, 96, 1)
  const uni = valuesOver(ground, blades, 80, 90)
  // The same clipmap knowing no block's range: every tile boxed on the terrain's whole ground.
  const ranges = new Float32Array(ground.texels.ranges.length)
  for (let k = 0; k < ranges.length; k += 2) ranges.set(uni.ground, k)
  const loose: GroundRead = { ...ground, texels: { ...ground.texels, ranges } }
  let tight = 0,
    wide = 0
  for (let k = 0; k < uni.rings; k++) {
    const [ox, oz] = uni.ringOrigin[k]!
    for (let j = 0; j < uni.tileSide ** 2; j++) {
      const fx = ox + (j % uni.tileSide) * BLADE_TILE,
        fz = oz + Math.floor(j / uni.tileSide) * BLADE_TILE
      const shown = bladeTileShown(uni, ground, k, fx, fz, () => false)
      const before = bladeTileShown(uni, loose, k, fx, fz, () => false)
      assert.ok(before || !shown, `tile ${j} of ring ${k}: shown by its own ground alone`)
      if (shown) tight++
      if (before) wide++
      if (shown) continue
      for (let c = 0; c < BLADE_TILE * BLADE_TILE; c++) {
        const x = fx + (c % BLADE_TILE),
          z = fz + Math.floor(c / BLADE_TILE)
        if (!bladeLeaf(uni, x, z, k)) continue
        const s = bladeSeed(uni, ground, x, z, k)
        if (s.kept)
          assert.equal(
            bladeRange(uni, s, () => false),
            BLADE_NONE,
            `tile ${j}, ${k}`,
          )
      }
    }
  }
  assert.ok(tight < wide, `${tight} tiles on their own ground, ${wide} on the terrain's`)
})

test('the programs name every binding they read and compile to one text each', () => {
  for (const program of [BLADE_SEED_WGSL, BLADE_ARGS_WGSL]) {
    assert.ok(typeof program === 'string' && program.length > 0)
    for (const name of ['uni', 'counters'])
      assert.match(program, new RegExp(`var(<[^>]+>)? ${name}:`))
  }
  for (const name of [
    'groundBlock',
    'groundRanges',
    'hizPyramid',
    'hizLevels',
    'hizDepth',
    'groundAlbedo',
    'tiles',
    'records',
  ])
    assert.match(BLADE_SEED_WGSL, new RegExp(`var(<[^>]+>)? ${name}:`))
})

test("a range's surplus passes to the next, 13 vertices to 9 then 5, and the shader places as its twin", () => {
  const uni = valuesAt(variety(), [40, 5, 40])
  // Rooms of 2, 1 and 2 blades.
  uni.ranges.splice(0, 4, 0, 2, 3, 5)
  const run = (counters: number[]) =>
    shaderRun<{ bladePlace(range: number, at: number): number }>(
      wgslModule(bladePlaceWgsl),
      ['bladePlace'],
      { uni, counters },
    )
  const shader = [0, 0, 0, 0],
    twin = [0, 0, 0, 0]
  const placed: number[] = []
  // Four blades of range 0, then one of range 1 and one of range 2, each at its range's next place.
  for (const range of [0, 0, 0, 0, 1, 2]) {
    const at = uni.ranges[range]! + twin[1 + range]!
    twin[1 + range]!++
    shader[1 + range]!++
    const place = bladePlace(uni, twin, range, at)
    assert.equal(run(shader).bladePlace(range, at), place)
    placed.push(place)
  }
  assert.deepEqual(shader, twin)
  // Range 0 holds two; its next two pass to range 1, whose room takes one, the last to range 2;
  // range 1's own passes to range 2, which then has none left for its own.
  assert.deepEqual(placed, [0, 1, 2, 3, 4, BLADE_NO_RECORD])
})

/** A flat ground the layer weighs 1 on everywhere, about `(x, z)`. */
function meadowAround(x: number, z: number): GroundRead {
  const texels = GROUND_CLIPMAP_LEVELS * SIDE * SIDE,
    words = new Uint8Array(4 * texels)
  for (let t = 0; t < texels; t++) words.set([255, 0, 255, 255], 4 * t)
  return {
    texels: {
      heights: new Float32Array(texels),
      words,
      ranges: new Float32Array(2 * GROUND_CLIPMAP_LEVELS * GROUND_RANGE_SIDE ** 2),
    },
    origins: Array.from(
      { length: 2 * GROUND_CLIPMAP_LEVELS },
      (_, i) => Math.floor((i & 1 ? z : x) / 2 ** (i >> 1)) - SIDE / 2,
    ),
    grid: { quad: 1, samplesX: 100_001, samplesZ: 100_001 },
  }
}

/**
 * The blades the two passes draw at the most density on a 4K screen (3840 × 2160 pixels), `high`
 * radians of view from top to bottom, the eye `lift` metres over a flat meadow looking along
 * `look`: the seeding's values, and the range each drawn blade asks, as the shader runs them — the
 * tiles shown, their leaves' blades and ranges.
 */
function drawnAt4K(
  blades: CheckedBlades,
  high: number,
  lift: number,
  look: [number, number, number],
) {
  const width = 3840,
    height = 2160,
    focal = height / 2 / Math.tan(high / 2)
  const f = look.map((v, _, a) => v / Math.hypot(...a)) as [number, number, number]
  const r = [f[2], 0, -f[0]].map((v, _, a) => v / Math.hypot(...a))
  const u = [r[1]! * f[2] - r[2]! * f[1], r[2]! * f[0] - r[0]! * f[2], r[0]! * f[1] - r[1]! * f[0]]
  const m = new Array<number>(16).fill(0)
  for (let c = 0; c < 3; c++) {
    m[4 * c] = ((2 * focal) / width) * r[c]!
    m[4 * c + 1] = ((2 * focal) / height) * u[c]!
    m[4 * c + 3] = f[c]!
  }
  m[14] = 0.1
  const eye: [number, number, number] = [5000.3, lift, 5000.7]
  const uni = bladeSeedValues(
    blades,
    1,
    SEED,
    {
      eye,
      lift,
      localToClip: m,
      forward: f,
      focal,
      near: 0.1,
      width,
      height,
      pyramid: false,
      albedo: false,
    },
    [0, 0],
  )!
  const ground = meadowAround(eye[0], eye[2]),
    none = () => false
  const own: number[] = []
  for (let k = 0; k < uni.rings; k++) {
    const [ox, oz] = uni.ringOrigin[k]!
    for (let j = 0; j < uni.tileSide ** 2; j++) {
      const fx = ox + (j % uni.tileSide) * BLADE_TILE,
        fz = oz + Math.floor(j / uni.tileSide) * BLADE_TILE
      if (!bladeTileShown(uni, ground, k, fx, fz, none)) continue
      for (let c = 0; c < BLADE_TILE * BLADE_TILE; c++) {
        const x = fx + (c % BLADE_TILE),
          z = fz + Math.floor(c / BLADE_TILE)
        if (!bladeLeaf(uni, x, z, k)) continue
        const s = bladeSeed(uni, ground, x, z, k)
        if (s.kept) {
          const range = bladeRange(uni, s, none)
          if (range < BLADE_NONE) own.push(range)
        }
      }
    }
  }
  /** The blades drawn in each range, placed as `bladeCells` places them in `ranges`: none lost,
   *  none placed twice. */
  const drawn = (ranges: number[]) => {
    const at = { ...uni, ranges: ranges as typeof uni.ranges },
      counters = [0, 0, 0, 0],
      taken = new Set<number>()
    for (const range of own) {
      const place = bladePlace(at, counters, range, ranges[range]! + counters[1 + range]!++)
      assert.notEqual(place, BLADE_NO_RECORD, 'a blade lost')
      assert.ok(!taken.has(place), `record ${place} twice`)
      taken.add(place)
    }
    return [0, 1, 2].map((r) => Math.min(counters[1 + r]!, ranges[r + 1]! - ranges[r]!))
  }
  return { uni, own, drawn }
}

test('at the most density on a 4K screen, every blade the passes draw finds a record, bounded whatever the density', () => {
  // 60° high, 1.7 m over the ground looking a little down.
  const { uni, own, drawn } = drawnAt4K(
    variety({ density: 500_000 }),
    Math.PI / 3,
    1.7,
    [1, -0.08, 0.2],
  )
  const counted = [0, 1, 2].map((r) => own.filter((range) => range === r).length)
  assert.ok(counted[0]! > 1 << 16, `${counted[0]} blades of 13 vertices`)
  // The rooms the rings give hold every range's own.
  assert.deepEqual(drawn(uni.ranges), counted)
  assert.ok(uni.ranges[3] <= BLADE_RECORDS_MOST)
  // Rooms of 64 Ki, 128 Ki and 256 Ki blades: the nearest range's surplus is drawn with 9
  // vertices, none lost.
  const small = drawn([0, 1 << 16, 3 << 16, 7 << 16])
  assert.equal(small[0], 1 << 16)
  assert.equal(small[0]! + small[1]! + small[2]!, own.length)
})

test('an eye low over the ground looking along it, a wide view, broad blades: every blade still finds a record', () => {
  // 90° high, 30 cm over the ground looking level, blades 5 to 10 cm wide: the nearest ring nearly
  // whole within the frustum, its blades kept by their width far off.
  const { uni, own, drawn } = drawnAt4K(
    variety({ density: 500_000 }, { width: [0.05, 0.1] }),
    Math.PI / 2,
    0.3,
    [1, 0, 0.2],
  )
  // More than the rings' cells, `(3π/4) across²`, which once sized the rooms and lost 4 % of them.
  assert.ok(own.length > (3 / 4) * uni.ranges[3], `${own.length} blades in ${uni.ranges[3]}`)
  const placed = drawn(uni.ranges)
  assert.equal(placed[0]! + placed[1]! + placed[2]!, own.length)
})
