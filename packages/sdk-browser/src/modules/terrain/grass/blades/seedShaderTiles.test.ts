// The seeding's tiles run on the processor (`seedWgsl.ts`, its twin `seed.ts`): a cell is a leaf where
// its tile's shared ancestors and its own are opened, and a tile inside the frustum keeps every blade
// of it, skipping the frustum's test.
import test from 'node:test'
import assert from 'node:assert/strict'
import { BLADE_TILE, BLADE_TILE_INSIDE } from './seedWgsl.ts'
import {
  bladeBoxOutside,
  bladeCellLeaf,
  bladeLeaf,
  bladeTileOpen,
  bladeRange,
  bladeLevelSeed,
  bladeTileCull,
  ringSlot,
} from './seed.ts'
import { variety, groundNear, valuesAt, valuesOver } from './seed.fixture.ts'
import { runner } from './seedShader.fixture.ts'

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
