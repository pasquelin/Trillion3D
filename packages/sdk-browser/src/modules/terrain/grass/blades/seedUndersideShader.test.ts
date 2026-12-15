// The seeding that clears the blades under objects, its shader run on the processor (`seedWgsl.ts`)
// answering as its twin: blades and tiles, on a terrain stretched up, valid WGSL.
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { wgslModule } from '../../../../../../math/src/wgsl/assemble.ts'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../../../materials/texture/shaderRunMatrix.fixture.ts'
import {
  GROUND_CLIPMAP_SIDE as SIDE,
  groundBlockRange,
  groundClipmapBindings,
  groundRangesBinding,
} from './groundClipmapWgsl.ts'
import { ensureUndersideMap, followUnderside } from './underside.ts'
import { boxShape, eyeAt, IDENTITY, terrainOf, undersideDevice } from './underside.fixture.ts'
import {
  edgeOf,
  UNDERSIDE_BLOCK_SIDE as R,
  UNDERSIDE_LEVELS,
  UNDERSIDE_SIDE,
  UNDERSIDE_TEXEL,
  undersideBindings,
} from './undersideWgsl.ts'
import {
  BLADE_TILE,
  BLADE_SEED_WGSL,
  BLADE_UNDERSIDE,
  bladeClearedWgsl,
  bladeLevelSeedWgsl,
  bladeTileShownWgsl,
} from './seedWgsl.ts'
import {
  bladeCleared,
  bladeLevelSeed,
  bladeTileShown,
  forEachRingCell,
  ringSlot,
  type BladeSeed,
  type BladeSeedValues,
  type GroundRead,
  type UndersideRead,
} from './seed.ts'
import { ground, values, objects } from './seedUnderside.fixture.ts'

/** The seeding's shader run on the processor over `g`, the undersides `under` and the values
 *  `uni`. */
function seedRun(g: GroundRead, under: UndersideRead, uni: BladeSeedValues) {
  const R2 = UNDERSIDE_SIDE
  const load = (texture: string, c: number[], layer: number) => {
    if (texture === 'ranges') return [...groundBlockRange(g.texels, c[0]!, c[1]!, layer), 0, 1]
    if (texture === 'uHeights')
      return [under.texels.heights[(layer * R2 + c[1]!) * R2 + c[0]!], 0, 0, 1]
    if (texture === 'uEdges')
      return [edgeOf(under.texels.edges[(layer * R2 + c[1]!) * R2 + c[0]!]!), 0, 0, 1]
    if (texture === 'uBlocks')
      return [under.texels.blocks[(layer * R + c[1]!) * R + c[0]!], 0, 0, 1]
    const at = (layer * SIDE + c[1]!) * SIDE + c[0]!
    return texture === 'heights'
      ? [g.texels.heights[at], 0, 0, 1]
      : [...g.texels.words.subarray(4 * at, 4 * at + 4)].map((b) => b / 255)
  }
  const origin = (o: ArrayLike<number>, n: number) =>
    Array.from({ length: n }, (_, l) => [o[2 * l], o[2 * l + 1], 0, 0])
  const { quad, samplesX, samplesZ } = g.grid
  return shaderRun<{
    bladeLevelSeed(c: number[], k: number): BladeSeed
    bladeCleared(s: BladeSeed): boolean
    bladeTileShown(k: number, first: number[]): boolean
  }>(
    wgslModule(
      groundClipmapBindings(0, 1),
      groundRangesBinding(0, 4),
      undersideBindings(0, 12),
      bladeLevelSeedWgsl,
      bladeClearedWgsl,
      bladeTileShownWgsl,
    ),
    ['bladeLevelSeed', 'bladeCleared', 'bladeTileShown'],
    {
      uni: { ...uni, localToClip: new Mat(uni.localToClip) },
      groundBlock: {
        origin: origin(g.origins, 5),
        quad: [quad, (samplesX - 1) * quad, (samplesZ - 1) * quad, 0],
      },
      groundHeights: 'heights',
      groundWords: 'words',
      groundRanges: 'ranges',
      undersideBlock: {
        origin: origin(under.origins, UNDERSIDE_LEVELS),
        texel: [UNDERSIDE_TEXEL, under.rise, 0, 0],
      },
      undersideHeights: 'uHeights',
      undersideEdges: 'uEdges',
      undersideBlocks: 'uBlocks',
      textureLoad: load,
      hiddenByPyramid: () => false,
    },
  )
}

test('the shader clears as its twin: blades and tiles', () => {
  const g = ground(),
    under = objects(g),
    uni = values(g, true)
  const run = seedRun(g, under, uni)
  let cleared = 0,
    near = 0
  assert.ok(uni.fine > 0)
  for (let k = -uni.fine; k < uni.rings; k++) {
    let n = 0
    forEachRingCell(uni, k, (x, z) => {
      if (n++ % 7) return
      const s = bladeLevelSeed(uni, g, x, z, k)
      if (!s.kept) return
      const twin = bladeCleared(uni, under, s)
      assert.equal(run.bladeCleared(run.bladeLevelSeed([x, z], k)), twin, `${x}, ${z} of ${k}`)
      if (twin) cleared++
      if (twin && k < 0) near++
    })
    const [ox, oz] = uni.ringOrigin[ringSlot(uni, k)]!
    for (let j = 0; j < uni.tileSide ** 2; j += 2) {
      const first = [
        ox + (j % uni.tileSide) * BLADE_TILE,
        oz + Math.floor(j / uni.tileSide) * BLADE_TILE,
      ]
      assert.equal(
        run.bladeTileShown(k, first),
        bladeTileShown(uni, g, k, first[0]!, first[1]!, () => false, under),
      )
    }
  }
  assert.ok(cleared > 20 && near > 20, `${cleared} cleared, ${near} of the near rings`)
})

test('on a terrain stretched up, a blade is cleared by where its tip stands in the world, not by its height read in local metres', () => {
  // Twice as tall as wide: a local metre up is two of the world's; a blade's height is told in the
  // least scale's metres, the world's here.
  const world = Float64Array.from(IDENTITY)
  world[5] = 2
  const kit = undersideDevice()
  const map = ensureUndersideMap(kit.device, {}, {}, true)
  // A table whose top's underside stands 0.4 m up in the world, 0.2 local.
  const shapes = [boxShape([-1, 0.4, -1], [1, 0.5, 1])]
  followUnderside(map, eyeAt(0, 0), { revision: 1, shapes }, terrainOf(world), 1, Infinity)
  kit.take(map)
  const under: UndersideRead = { texels: kit.texels, origins: map.origins, rise: map.blockRise[0] }
  const uni = { flags: BLADE_UNDERSIDE } as BladeSeedValues
  const blade = (height: number) => ({ root: [0, 0, 0], height }) as unknown as BladeSeed
  assert.equal(bladeCleared(uni, under, blade(0.3)), false, 'a 0.3 m blade stands under it')
  assert.equal(bladeCleared(uni, under, blade(0.5)), true, 'a 0.5 m one comes through')
})

test('the seeding that reads the undersides is valid WGSL (naga, where installed)', (t) => {
  const naga = spawnSync('naga', ['--version'])
  if (naga.error) return t.skip('naga is not installed')
  const dir = mkdtempSync(join(tmpdir(), 'undersides-'))
  try {
    const file = join(dir, 'seed.wgsl')
    writeFileSync(file, BLADE_SEED_WGSL)
    const run = spawnSync('naga', [file], { encoding: 'utf8' })
    assert.equal(run.status, 0, run.stderr)
  } finally {
    rmSync(dir, { recursive: true })
  }
})

// Pass A boxes a tile up to its tallest blade's tip as pass B places it: the blade's height times
// the terrain's rise. On a terrain stretched up, a frustum whose floor lies over every tip keeps no
// tile, though it lies under the tips' height read in local metres.
test("on a terrain stretched up, the first pass boxes a tile to its blades' tips as they stand", () => {
  const g = ground(0),
    uni = values(g, true),
    h = uni.bladeHeight[1],
    none = () => false
  // One plane: the world over three quarters of the tallest blade above the flat ground.
  const floor = 0.75 * h - uni.eye[1]
  uni.planes = [
    [0, 1, 0, -floor],
    ...Array.from({ length: 5 }, () => [0, 0, 0, 0]),
  ] as typeof uni.planes
  const shown = (rise: number) => {
    const read = { ...objects(g), rise }
    const run = seedRun(g, read, uni)
    let count = 0
    for (let k = 0; k < uni.rings; k++) {
      const [ox, oz] = uni.ringOrigin[k]!
      for (let j = 0; j < uni.tileSide ** 2; j += 3) {
        const first = [
          ox + (j % uni.tileSide) * BLADE_TILE,
          oz + Math.floor(j / uni.tileSide) * BLADE_TILE,
        ]
        const twin = bladeTileShown(uni, g, k, first[0]!, first[1]!, none, read)
        assert.equal(run.bladeTileShown(k, first), twin, `tile ${j} of ring ${k}`)
        if (twin) count++
      }
    }
    return count
  }
  const whole = shown(1),
    half = shown(0.5)
  assert.ok(whole > 0, 'not stretched: tips reach over the floor')
  assert.equal(half, 0, `stretched twice up: ${half} tiles of ${whole} still reach it`)
})
