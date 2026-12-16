// The seeding's shader text run on the processor (`seedWgsl.ts`) answers as its twin `seed.ts`: leaves,
// blades, tiles, ranges and tints; the first pass drops no tile that draws a blade.
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslModule } from '../../../../../../math/src/wgsl/assemble.ts'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../../../materials/texture/shaderRunMatrix.fixture.ts'
import {
  GROUND_CLIPMAP_SIDE as SIDE,
  groundAt,
  GROUND_HEIGHT_WEIGHT,
  groundBlockRange,
  groundClipmapBindings,
  groundRangesBinding,
} from './groundClipmapWgsl.ts'
import {
  BLADE_ALBEDO,
  BLADE_COUNTERS,
  BLADE_NO_RECORD,
  BLADE_NONE,
  BLADE_PYRAMID,
  BLADE_SEED_WGSL,
  BLADE_ARGS_WGSL,
  BLADE_NORMAL_BITS,
  BLADE_RECORD_BYTES,
  bladeGroundWordWgsl,
  BLADE_TILE,
  bladeLeafWgsl,
  bladeTileOpenWgsl,
  bladeNearestWgsl,
  bladePlaceWgsl,
  bladeRangeWgsl,
  bladeLevelSeedWgsl,
  bladeTileShownWgsl,
  bladeTileCullWgsl,
  bladeTintWgsl,
  BLADE_TILE_INSIDE,
} from './seedWgsl.ts'
import { UNDERSIDE_TEXEL } from './undersideWgsl.ts'
import { BLADE_DRAW_WGSL, bladeGroundOfWgsl } from './bladeWgsl.ts'
import { bladeGroundOf } from './blade.ts'
import {
  BLADE_RECORDS_MOST,
  bladeBoxOutside,
  bladeCellLeaf,
  bladeGroundWord,
  bladeLeaf,
  bladeOwnPlace,
  bladeTileOpen,
  bladePlace,
  bladeRange,
  bladeLevelSeed,
  bladeTileCull,
  bladeTileShown,
  bladeTint,
  ringSlot,
  type BladeSeed,
  type BladeSeedValues,
  type GroundRead,
} from './seed.ts'
import { variety, groundNear, valuesAt, valuesOver, leaves } from './seed.fixture.ts'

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
    bladeTileOpen(k: number, first: number[]): boolean
    bladeLevelSeed(c: number[], k: number): BladeSeed
    bladeTileShown(k: number, first: number[]): boolean
    bladeRange(s: BladeSeed, inside: boolean): number
    bladeTileCull(k: number, first: number[]): number
    bladeTint(s: BladeSeed): number
  }>(
    wgslModule(
      groundClipmapBindings(0, 1),
      groundRangesBinding(0, 4),
      bladeLeafWgsl,
      bladeTileOpenWgsl,
      bladeLevelSeedWgsl,
      bladeTileShownWgsl,
      bladeTileCullWgsl,
      bladeRangeWgsl,
      bladeTintWgsl,
    ),
    [
      'bladeLeaf',
      'bladeTileOpen',
      'bladeLevelSeed',
      'bladeTileShown',
      'bladeTileCull',
      'bladeRange',
      'bladeTint',
    ],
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
    assert.equal(run.bladeLeaf([x + 1, z], k), bladeCellLeaf(uni, x + 1, z, k))
    const s = bladeLevelSeed(uni, ground, x, z, k),
      w = run.bladeLevelSeed([x, z], k)
    assert.equal(w.kept, s.kept, `cell ${x}, ${z} of level ${k}`)
    assert.equal(w.distance, s.distance)
    if (!s.kept) continue
    kept++
    assert.deepEqual(
      [w.root, w.height, w.width, w.widen, w.packed, w.fade, w.weight],
      [s.root, s.height, s.width, s.widen, s.packed, s.fade, s.weight],
    )
    for (let i = 0; i < 3; i++) assert.ok(Math.abs(w.normal[i]! - s.normal[i]!) < 1e-12)
    // The ground the record carries is the ground at its root, as the raster read it there.
    const g = groundAt(ground.texels, ground.origins, ground.grid, s.root[0], s.root[2])
    assert.deepEqual([s.root[1], s.normal, s.weight], [g.height, g.normal, g.weight])
    const range = bladeRange(uni, s, hides)
    assert.equal(run.bladeRange(w, false), range)
    if (range === BLADE_NONE) continue
    ranged++
    assert.equal(run.bladeTint(w), bladeTint(uni, s, drawn))
  }
  assert.ok(kept > 300 && ranged > 50, `${kept} kept, ${ranged} drawn`)
  for (let k = -uni.fine; k < uni.rings; k++)
    for (let j = 0; j < uni.tileSide ** 2; j += 3) {
      const [ox, oz] = uni.ringOrigin[ringSlot(uni, k)]!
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
  for (let k = -uni.fine; k < uni.rings; k++) {
    const [ox, oz] = uni.ringOrigin[ringSlot(uni, k)]!
    for (let j = 0; j < uni.tileSide ** 2; j++) {
      const fx = ox + (j % uni.tileSide) * BLADE_TILE,
        fz = oz + Math.floor(j / uni.tileSide) * BLADE_TILE
      if (bladeTileShown(uni, ground, k, fx, fz, () => false)) continue
      for (let c = 0; c < BLADE_TILE * BLADE_TILE; c++) {
        const x = fx + (c % BLADE_TILE),
          z = fz + Math.floor(c / BLADE_TILE)
        if (!bladeLeaf(uni, x, z, k)) continue
        const s = bladeLevelSeed(uni, ground, x, z, k)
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
  for (let k = -uni.fine; k < uni.rings; k++) {
    const [ox, oz] = uni.ringOrigin[ringSlot(uni, k)]!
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
        const s = bladeLevelSeed(uni, ground, x, z, k)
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
    shaderRun<{
      bladePlace(range: number, at: number): number
      bladeNearest(count: number): number
      bladeSpill(range: number): number
    }>(wgslModule(bladePlaceWgsl, bladeNearestWgsl), ['bladePlace', 'bladeNearest', 'bladeSpill'], {
      uni,
      counters,
    })
  const shader = new Array<number>(BLADE_COUNTERS).fill(0),
    twin = new Array<number>(BLADE_COUNTERS).fill(0)
  const placed: number[] = []
  // Four blades of range 0, then one of range 1 and one of range 2, each a workgroup of one: the
  // nearest's counted in its room (`bladeNearest`), the others at their range's next place.
  for (const range of [0, 0, 0, 0, 1, 2]) {
    const place = bladeOwnPlace(uni, twin, range)
    let ran: number
    if (range === 0) {
      const first = run(shader).bladeNearest(1)
      ran = first === BLADE_NO_RECORD ? run(shader).bladeSpill(0) : uni.ranges[0]! + first
    } else ran = run(shader).bladePlace(range, uni.ranges[range]! + shader[1 + range]!++)
    assert.equal(ran, place)
    placed.push(place)
  }
  assert.deepEqual(shader, twin)
  // Range 0 holds two; its next two pass to range 1, whose room takes one, the last to range 2;
  // range 1's own passes to range 2, which then has none left for its own.
  assert.deepEqual(placed, [0, 1, 2, 3, 4, BLADE_NO_RECORD])
})

test("the one-triangle range's surplus takes the farthest's room, the middle's, then the nearest's from its top, and the shader places as its twin", () => {
  const uni = valuesAt(variety(), [40, 5, 40])
  // Rooms of 2 blades of one triangle, then 2, 1 and 2 blades, every blade asking one triangle.
  uni.ranges.splice(0, 4, 2, 4, 5, 7)
  const run = (counters: number[]) =>
    shaderRun<{ bladePlace(range: number, at: number): number }>(
      wgslModule(bladePlaceWgsl),
      ['bladePlace'],
      { uni, counters },
    )
  const shader = new Array<number>(BLADE_COUNTERS).fill(0),
    twin = new Array<number>(BLADE_COUNTERS).fill(0)
  const placed: number[] = []
  for (let n = 0; n < 8; n++) {
    // Range 3's room from record 0 (`bladeRangeBase`).
    const at = twin[4]!
    twin[4]!++
    shader[4]!++
    const place = bladePlace(uni, twin, 3, at)
    assert.equal(run(shader).bladePlace(3, at), place)
    placed.push(place)
  }
  assert.deepEqual(shader, twin)
  // Two in their own room, two in the farthest's, the middle's one, then the nearest's room from
  // its top down; none past it.
  assert.deepEqual(placed, [0, 1, 5, 6, 4, 3, 2, BLADE_NO_RECORD])
})

test("the middle range's surplus, every other room full, is drawn as one triangle rather than lost", () => {
  const uni = valuesAt(variety(), [40, 5, 40])
  uni.ranges.splice(0, 4, 1, 3, 4, 6)
  // The nearest's room given, the farthest's full: a blade of range 1 past its room.
  const counters = [0, 0, 1, 2, 0, 0, 0, 2]
  assert.equal(bladePlace(uni, [...counters], 1, 4), 0)
  const shader = [...counters]
  const ran = shaderRun<{ bladePlace(range: number, at: number): number }>(
    wgslModule(bladePlaceWgsl),
    ['bladePlace'],
    { uni, counters: shader },
  ).bladePlace(1, 4)
  assert.equal(ran, 0)
})

test("the farthest range's surplus takes the middle range's room, then the nearest's from its top, and the shader places as its twin", () => {
  const uni = valuesAt(variety(), [40, 5, 40])
  // Rooms of 2, 1 and 2 blades, every blade asking the farthest.
  uni.ranges.splice(0, 4, 0, 2, 3, 5)
  const run = (counters: number[]) =>
    shaderRun<{ bladePlace(range: number, at: number): number }>(
      wgslModule(bladePlaceWgsl),
      ['bladePlace'],
      { uni, counters },
    )
  const shader = new Array<number>(BLADE_COUNTERS).fill(0),
    twin = new Array<number>(BLADE_COUNTERS).fill(0)
  const placed: number[] = []
  for (let n = 0; n < 6; n++) {
    const at = uni.ranges[2]! + twin[3]!
    twin[3]!++
    shader[3]!++
    const place = bladePlace(uni, twin, 2, at)
    assert.equal(run(shader).bladePlace(2, at), place)
    placed.push(place)
  }
  assert.deepEqual(shader, twin)
  // Two in their own room, then range 1's one, then the nearest's room from its top down, never
  // among its own blades, which its workgroups count in blocks from its base; none past it.
  assert.deepEqual(placed, [3, 4, 2, 1, 0, BLADE_NO_RECORD])
})

test("a cell is a leaf where its tile's shared ancestors are opened and its own three are: the whole quadtree's answer, split", () => {
  // A tile is `BLADE_TILE` cells a side from a multiple of it (`ringOrigin`): a cell's ancestor four
  // levels up or more is its first cell's, `first >> (m − k)`. The first pass tests those once a
  // tile (`bladeTileOpen`), the second the cell and its three below (`bladeLeaf`); together they
  // answer the whole walk up the levels, cell by cell, whatever the eye, its lift or the near rings.
  const blades = variety({ endCullDistance: 400, startCullDistance: 200 }, { nearCover: 1 })
  const ground = groundNear(96, 96, 0.02)
  let leavesSeen = 0,
    tilesShut = 0
  for (const [eye, lift] of [
    [[0.3, 2, 0.7], 1.7],
    [[-517.25, 40, 1234.5], 30],
    [[88.8, 5, -3001.1], 0.2],
  ] as [[number, number, number], number][]) {
    const uni = valuesAt(blades, eye, { lift })
    const run = runner(uni, ground)
    for (let k = -uni.fine; k < uni.rings; k++) {
      const [ox, oz] = uni.ringOrigin[ringSlot(uni, k)]!
      assert.equal(ox & (BLADE_TILE - 1), 0)
      assert.equal(oz & (BLADE_TILE - 1), 0)
      // The ring's window, then one far beside it (`far`), its tiles past the rings.
      const side = uni.tileSide * BLADE_TILE
      for (let t = 0; t < 2 * uni.tileSide ** 2; t++) {
        const far = t >= uni.tileSide ** 2 ? 1 : 0,
          u = t - far * uni.tileSide ** 2
        const fx = ox + far * 24 * side + (u % uni.tileSide) * BLADE_TILE,
          fz = oz - far * 12 * side + Math.floor(u / uni.tileSide) * BLADE_TILE
        const open = bladeTileOpen(uni, k, fx, fz)
        if (t % 7 === 0) assert.equal(run.bladeTileOpen(k, [fx, fz]), open, `tile ${fx}, ${fz}`)
        if (!open) tilesShut++
        for (let n = 0; n < BLADE_TILE * BLADE_TILE; n++) {
          const x = fx + (n % BLADE_TILE),
            z = fz + Math.floor(n / BLADE_TILE)
          const whole = bladeLeaf(uni, x, z, k)
          assert.equal(open && bladeCellLeaf(uni, x, z, k), whole, `cell ${x}, ${z} of ${k}`)
          if (whole) leavesSeen++
          if ((t + n) % 97 === 0)
            assert.equal(run.bladeLeaf([x, z], k), bladeCellLeaf(uni, x, z, k))
        }
      }
    }
  }
  assert.ok(leavesSeen > 1000 && tilesShut > 100, `${leavesSeen} leaves, ${tilesShut} tiles shut`)
})

test("a tile whose box lies inside the frustum holds every blade of it inside: the blades skip the frustum's test and keep their range", () => {
  // `bladeTileCull` marks a tile `BLADE_TILE_INSIDE` where the box it is shown by — its top raised
  // to a whole blade over its highest ground — lies inside every plane by a margin; each blade's
  // box (`bladeRange`'s) lies within it, its root in the tile, its reach no more than the tile's:
  // `bladeBoxOutside` holds it outside none, so the range is the same without the test.
  const blades = variety(
    { endCullDistance: 120, startCullDistance: 60 },
    { width: [0.02, 0.05], height: [0.1, 0.9] },
  )
  const ground = groundNear(96, 96, 0.02)
  let inside = 0,
    checked = 0
  for (const [x, z] of [
    [80, 90],
    [60, 70],
    [110, 40],
  ]) {
    const uni = valuesOver(ground, blades, x!, z!)
    const run = runner(uni, ground)
    for (let k = -uni.fine; k < uni.rings; k++) {
      const [ox, oz] = uni.ringOrigin[ringSlot(uni, k)]!
      for (let t = 0; t < uni.tileSide ** 2; t++) {
        const fx = ox + (t % uni.tileSide) * BLADE_TILE,
          fz = oz + Math.floor(t / uni.tileSide) * BLADE_TILE
        const cull = bladeTileCull(uni, ground, k, fx, fz, () => false)
        if (t % 5 === 0) assert.equal(run.bladeTileCull(k, [fx, fz]), cull, `tile ${fx}, ${fz}`)
        if (cull !== BLADE_TILE_INSIDE) continue
        inside++
        for (let n = 0; n < BLADE_TILE * BLADE_TILE; n++) {
          const cx = fx + (n % BLADE_TILE),
            cz = fz + Math.floor(n / BLADE_TILE)
          if (!bladeLeaf(uni, cx, cz, k)) continue
          const s = bladeLevelSeed(uni, ground, cx, cz, k)
          if (!s.kept) continue
          checked++
          const reach = s.height + s.width
          const lo = [s.root[0] - reach, s.root[1], s.root[2] - reach],
            hi = [s.root[0] + reach, s.root[1] + s.height, s.root[2] + reach]
          assert.equal(bladeBoxOutside(uni, lo, hi), false, `blade of ${cx}, ${cz}`)
          assert.equal(
            bladeRange(uni, s, () => false, true),
            bladeRange(uni, s, () => false, false),
          )
        }
      }
    }
  }
  assert.ok(inside > 20 && checked > 1000, `${inside} tiles inside, ${checked} blades`)
})

test("a drawn blade's record: its root, its words, and the ground under it, six words with no gap", () => {
  assert.equal(BLADE_RECORD_BYTES, 24)
  const text = BLADE_SEED_WGSL
  assert.match(
    text,
    /struct BladeRecord\{rootX:f32,rootZ:f32,packed:u32,tint:u32,ground:f32,normalWeight:u32,?\}/,
  )
  assert.match(
    text,
    /record=BladeRecord\(s\.root\.x,s\.root\.z,s\.packed,bladeTint\(s\),s\.root\.y,bladeGroundWord\(s\.normal,s\.weight\)\);/,
  )
  // The raster reads the ground from it, never the clipmap.
  assert.doesNotMatch(BLADE_DRAW_WGSL, /groundAt\(/)
  assert.match(String(BLADE_DRAW_WGSL), /let ground=bladeGroundOf\(r\.normalWeight\);/)
  // The most records a variety's ranges ask fit WebGPU's least storage binding, 128 MiB.
  assert.ok(
    BLADE_RECORD_BYTES * BLADE_RECORDS_MOST <= 2 ** 27,
    `${BLADE_RECORD_BYTES * BLADE_RECORDS_MOST} bytes`,
  )
})

/** Unit normals over the whole sphere, a Fibonacci spiral of `count`, and those about the poles,
 *  the equator and the octahedron's folds. */
function normals(count: number) {
  const all: number[][] = []
  for (let i = 0; i < count; i++) {
    const y = 1 - (2 * (i + 0.5)) / count,
      r = Math.sqrt(1 - y * y),
      a = i * 2.399963229728653
    all.push([r * Math.cos(a), y, r * Math.sin(a)])
  }
  for (const v of [
    [0, 1, 0],
    [0, -1, 0],
    [1, 0, 0],
    [0, 0, -1],
    [0.6, 0, 0.8],
    [0.3, 0.5, -0.2],
  ])
    all.push(v.map((c) => c / Math.hypot(...v)))
  return all
}

const angle = (a: readonly number[], b: readonly number[]) =>
  Math.acos(Math.min(1, a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!))

test("the ground under a blade in one word: its normal within 0.06° whatever its slope, the layer's weight to the nearest 255th, the shader as its twin", () => {
  const uni = valuesAt(variety(), [0, 1.7, 0])
  const shader = shaderRun<{
    bladeGroundWord(normal: number[], weight: number): number
    bladeGroundOf(word: number): number[]
  }>(wgslModule(bladeGroundWordWgsl, bladeGroundOfWgsl), ['bladeGroundWord', 'bladeGroundOf'], {
    uni: { ...uni, localToClip: new Mat(uni.localToClip) },
  })
  let most = 0
  const all = normals(20000)
  for (let i = 0; i < all.length; i++) {
    const n = all[i]!,
      weight = Math.min(1, (i % 256) / 255 + ((i * 7) % 5) / 2000)
    const word = bladeGroundWord(n, weight),
      back = bladeGroundOf(word)
    const error = angle(n, back)
    most = Math.max(most, error)
    assert.ok(Math.abs(back[3]! - weight) <= 0.5 / 255 + 1e-9, `weight ${weight}: ${back[3]}`)
    // The shader in f32: its cells at most one off the twin's, its decoding the twin's.
    const ran = shader.bladeGroundWord(n, weight)
    for (const shift of [0, BLADE_NORMAL_BITS])
      assert.ok(Math.abs(((ran >>> shift) & 4095) - ((word >>> shift) & 4095)) <= 1)
    assert.equal(ran >>> 24, word >>> 24)
    const decoded = shader.bladeGroundOf(word)
    for (let k = 0; k < 4; k++) assert.ok(Math.abs(decoded[k]! - back[k]!) < 1e-6)
  }
  // The decoded normal’s error, the one change of the image: under 0.06° on any slope.
  assert.ok(most < (0.06 * Math.PI) / 180, `${(most * 180) / Math.PI}° at most`)
})
