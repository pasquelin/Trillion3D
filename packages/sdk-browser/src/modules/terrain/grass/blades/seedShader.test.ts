// The seeding's shader text run on the processor (`seedWgsl.ts`) answers as its twin `seed.ts`: leaves,
// blades, tiles, ranges and tints; the first pass drops no tile that draws a blade.
import test from 'node:test'
import assert from 'node:assert/strict'
import { groundAt, GROUND_HEIGHT_WEIGHT } from './groundClipmapWgsl.ts'
import {
  BLADE_ALBEDO,
  BLADE_NONE,
  BLADE_PYRAMID,
  BLADE_SEED_WGSL,
  BLADE_ARGS_WGSL,
  BLADE_TILE,
} from './seedWgsl.ts'
import {
  bladeCellLeaf,
  bladeLeaf,
  bladeRange,
  bladeLevelSeed,
  bladeTileShown,
  bladeTint,
  ringSlot,
  type GroundRead,
} from './seed.ts'
import { variety, groundNear, valuesOver, leaves } from './seed.fixture.ts'
import { runner } from './seedShader.fixture.ts'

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
