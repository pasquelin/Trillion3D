import test from 'node:test'
import assert from 'node:assert/strict'
import { PAGED_SHADOW_DEFAULT_SHADOWS } from '../../../lighting/shadows/pagedShadow/mapSettings.ts'
import { cascadeSphere } from '../../../lighting/shadows/classic/cascadeSplits.ts'
import { DENSE_ENTRY_WORDS, createDenseTiles, writeDenseEntries } from './denseEntries.ts'
import { localMip, sunLevelIndexOf } from './denseLevels.ts'

test("a cascade's sphere reaches its farthest corner, at least a centimetre, its centre held between its planes", () => {
  const s = cascadeSphere(100, 1000, 1, 0.5)
  assert.ok(s.depth >= 100 && s.depth <= 1000)
  const far = Math.hypot(1000, 500, 1000 - s.depth)
  const near = Math.hypot(100, 50, s.depth - 100)
  assert.ok(Math.abs(s.radius - Math.max(far, near)) < 1e-6)
  assert.equal(cascadeSphere(0, 0.0001, 0, 0).radius, 1)
})

test('a cascade takes the level whose texels are the nearest at or above those of its resolution, held to the levels there are', () => {
  // A sphere of 2^13 cm radius at 2048 texels: 2^14 cm over 2048 texels is 8 cm, a level of absolute 2^a with 2^(a+2)/16384 >= 8 → a = 15.
  assert.equal(sunLevelIndexOf({ radius: 2 ** 13 }, 2048, 6, 40), 15 - 6)
  assert.equal(sunLevelIndexOf({ radius: 2 ** 13 }, 2048, 6, 5), 4)
  assert.equal(sunLevelIndexOf({ radius: 1 }, 2048, 6, 40), 0)
})

test("a local light's map is the mip whose texels are the nearest at or under its resolution", () => {
  assert.equal(localMip(16384), 0)
  assert.equal(localMip(2048), 3)
  assert.equal(localMip(1500), 4)
  assert.equal(localMip(1), 7)
})

test('the entries hold each cascade of a sun and each face of a local light, in the world units', () => {
  const buffer = new ArrayBuffer(DENSE_ENTRY_WORDS * 4 * 64)
  const words = new Uint32Array(buffer)
  const floats = new Float32Array(buffer)
  const camera = { perspective: true, forward: [0, 0, -1], tanX: 1, tanY: 0.5 }
  const view = { distanceScale: 1, maxCascades: 10, transitionScale: 1, near: 10 }
  const count = writeDenseEntries(
    words,
    floats,
    [{ firstId: 8192, firstLevel: 6, levelCount: 30 }],
    [{ key: 0, spot: false, firstId: 3, mapCount: 6, resolution: 2048 }],
    camera,
    view,
    PAGED_SHADOW_DEFAULT_SHADOWS,
  )
  assert.equal(count, 4 + 6)
  // Each cascade is a map of its own, past the clipmap's 30 levels.
  for (let k = 0; k < 4; k++) assert.equal(words[k * DENSE_ENTRY_WORDS + 4], 8192 + 30 + k)
  assert.ok(floats[2]! < 0, 'the centre lies ahead of the eye')
  assert.equal(words[4 * DENSE_ENTRY_WORDS + 4], 3)
  assert.equal(words[4 * DENSE_ENTRY_WORDS + 5], 3)
  // An orthographic view draws no cascade.
  assert.equal(
    writeDenseEntries(
      words,
      floats,
      [{ firstId: 0, firstLevel: 0, levelCount: 3 }],
      [],
      { ...camera, perspective: false },
      view,
      PAGED_SHADOW_DEFAULT_SHADOWS,
    ),
    0,
  )
})

function writeTiles(
  suns: Parameters<typeof writeDenseEntries>[2],
  locals: Parameters<typeof writeDenseEntries>[3],
) {
  const data = new ArrayBuffer(16 * DENSE_ENTRY_WORDS * 4)
  const tiles = createDenseTiles()
  const camera = { perspective: true, forward: [0, 0, -1], tanX: 1, tanY: 1 }
  const view = { distanceScale: 1, maxCascades: 10, transitionScale: 1, near: 10 }
  writeDenseEntries(
    new Uint32Array(data),
    new Float32Array(data),
    suns,
    locals,
    camera,
    view,
    PAGED_SHADOW_DEFAULT_SHADOWS,
    tiles,
  )
  // Each map's tile by its id, read as the tests read them.
  const byId = new Map()
  for (const tile of tiles.maps.slice(0, tiles.count)) byId.set(tile.mapId, tile)
  return byId
}

test('every map an entry asks gets a tile: a local face its mip, a cascade the sphere in its level and a page more', () => {
  const tiles = writeTiles(
    [{ firstId: 0, firstLevel: 6, levelCount: 40 }],
    [{ key: 1, spot: false, firstId: 50, mapCount: 2, resolution: 2048 }],
  )
  assert.deepEqual(tiles.get(50), {
    mapId: 50,
    mip: 3,
    side: 2048,
    noDynamic: undefined,
    bias: undefined,
  })
  assert.ok(tiles.has(51))
  const cascade = [...tiles.values()].find((t) => t.mapId < 50)
  assert.ok(cascade && cascade.side % 128 === 0 && cascade.side >= 128)
})

test('a cascade’s tile carries its draw bias, a spot light’s map its own and a point light’s cube none', () => {
  const tiles = writeTiles(
    [{ firstId: 0, firstLevel: 6, levelCount: 40 }],
    [
      { key: 1, spot: true, firstId: 50, mapCount: 1, resolution: 2048 },
      { key: 2, spot: false, firstId: 60, mapCount: 6, resolution: 2048 },
    ],
  )
  assert.ok(tiles.get(50).bias.constant > 0)
  assert.equal(tiles.get(60).bias, undefined)
  const cascades = [...tiles.values()].filter((t) => t.mapId < 50)
  assert.equal(cascades.length, 4)
  assert.ok(cascades.every((t) => t.bias.constant > 0 && t.bias.slope > 0))
  // Each cascade is biased by its own sphere: the farther, the larger.
  for (let k = 1; k < 4; k++) assert.ok(cascades[k].bias.constant > cascades[k - 1].bias.constant)
})
